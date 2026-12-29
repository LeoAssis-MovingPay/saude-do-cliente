import { Inject, Injectable } from '@nestjs/common';
import {
  type JobRecalcularSaude,
  type LoteConexoes,
  type LoteRegistradora,
  type LoteUso,
  type NivelLog,
  type RegrasUso,
  consultaDasParadas,
  demandaDaRegistradora,
  nomeArranjo,
} from '@saude/contracts';
import { type Banco, logs, painel, suporte, tpv, uso } from '@saude/db';
import {
  type ConfigScore,
  avaliarRegistradora,
  diaLocal,
  indicesDeUso,
  janelaRegistradora,
  lerConfigScore,
  nivelDeUso,
  somarMeses,
  ultimoMesFechado,
} from '@saude/score-engine';
import type { Queue } from 'bullmq';
import { CONFIG, type Config } from '../../config/config';
import { BANCO, FILA_SAUDE } from '../../infra/infra.module';

const NOMES: Record<string, string> = { CERC: 'CERC', TAG: 'TAG', B3: 'B3', B3_ACQUIRER: 'B3' };
/** O texto que o time lê para cada motivo que a rotina manda. */
export const MOTIVOS_REGISTRADORA: Record<string, { texto: string; acao: string }> = {
  loja_sem_cadastro: {
    texto: 'Loja sem cadastro ativo na registradora',
    acao: 'Conferir o cadastro das lojas e reenviar',
  },
  sem_token: { texto: 'Cliente sem token ativo', acao: 'Gerar o token na registradora' },
  fora_horario: { texto: 'Fora do horário de envio', acao: 'Conferir se foram reenviadas' },
  erro_registradora: { texto: 'A registradora recusou o envio', acao: 'Ver o erro no Manager' },
  outro: { texto: 'Ainda sem resposta da registradora', acao: 'Conferir se foram reenviadas' },
};

type Detalhe = { motivo: string; bandeira: string; urs: number }[] | undefined;
/** O mesmo cliente com duas referências: junta por motivo e bandeira. Um lado sem detalhe = dia sem detalhe. */
function somarDetalhe(a: Detalhe, b: Detalhe): Detalhe {
  if (!a || !b) return undefined;
  const m = new Map<string, { motivo: string; bandeira: string; urs: number }>();
  for (const x of [...a, ...b]) {
    const k = `${x.motivo}|${x.bandeira}`;
    m.set(k, { ...x, urs: x.urs + (m.get(k)?.urs ?? 0) });
  }
  return [...m.values()];
}

export interface UsoEmpresa {
  indice: number | null;
  nivel: { letra: string; peso: number } | null;
  excecao: { letra: string; motivo: string; valido_ate: string | null; criado_por: string } | null;
  transacoes: number | null;
  urs: number | null;
}

@Injectable()
export class UsoService {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue<JobRecalcularSaude>,
  ) {}

  hoje() {
    return diaLocal(new Date(), this.config.FUSO);
  }
  private mesRef() {
    return ultimoMesFechado(new Date(`${this.hoje()}T12:00:00Z`));
  }

  /** Índice e nível de uso da carteira com as regras dadas (as salvas, ou um rascunho na simulação). */
  async calcular(regras?: RegrasUso) {
    const [salvas, excecoes, carteira, meses] = await Promise.all([
      uso.regras(this.db),
      uso.excecoes(this.db, this.hoje()),
      uso.carteira(this.db),
      uso.usoPorMes(this.db, this.mesRef()),
    ]);
    const r = regras ?? salvas;
    const mes = this.mesRef();
    const entradas = carteira.map((e) => {
      const u = meses.get(e.id)?.get(mes);
      return { id: e.id, transacoes: u?.transacoes ?? null, urs: u?.urs ?? null };
    });
    const indices = indicesDeUso(entradas, r.peso_transacoes);
    const fixos = new Map(excecoes.filter((x) => !x.vencida).map((x) => [x.empresa_id, x]));
    const porEmpresa = new Map<string, UsoEmpresa>();
    for (const e of entradas) {
      const x = fixos.get(e.id);
      const n = x ? r.niveis.find((y) => y.letra === x.letra) : nivelDeUso(indices.get(e.id), r.niveis);
      porEmpresa.set(e.id, {
        indice: indices.get(e.id) ?? null,
        nivel: n ? { letra: n.letra, peso: n.peso } : null,
        excecao: x
          ? { letra: x.letra, motivo: x.motivo, valido_ate: x.valido_ate, criado_por: x.criado_por }
          : null,
        transacoes: e.transacoes,
        urs: e.urs,
      });
    }
    return { regras: r, porEmpresa, mes };
  }

  carteira() {
    return uso.carteira(this.db);
  }

  /** customer_id ou id do painel → empresa. */
  private async resolver(itens: { customer_id?: string; empresa_id?: string }[]) {
    const porCustomer = await tpv.empresasPorCustomer(this.db, [
      ...new Set(itens.flatMap((i) => (i.customer_id ? [i.customer_id] : []))),
    ]);
    const ids = [...new Set(itens.flatMap((i) => (i.empresa_id ? [i.empresa_id] : [])))];
    const existentes = new Set(
      ids.length
        ? (await this.db.selectFrom('empresas').select('id').where('id', 'in', ids).execute()).map(
            (e) => e.id,
          )
        : [],
    );
    const fora = new Set<string>();
    const achar = (i: { customer_id?: string; empresa_id?: string }) => {
      const id = i.empresa_id
        ? existentes.has(i.empresa_id)
          ? i.empresa_id
          : undefined
        : porCustomer.get(i.customer_id as string);
      if (!id) fora.add(i.empresa_id ?? `customer:${i.customer_id}`);
      return id;
    };
    return { achar, fora };
  }

  private registrar(nivel: NivelLog, origem: string, mensagem: string, detalhes: unknown) {
    return logs
      .gravar(this.db, [{ nivel, origem, mensagem, detalhes, enviado_por: 'painel' }])
      .catch(() => undefined);
  }

  /** Transações e URs por mês. Linhas da mesma empresa e mês no lote são somadas; reenviar substitui. */
  async ingerirUso(lote: LoteUso) {
    const { achar, fora } = await this.resolver(lote.itens);
    const somas = new Map<
      string,
      { empresa_id: string; mes: string; transacoes: number | null; urs: number | null }
    >();
    const mais = (a: number | null, b?: number) => (b == null ? a : (a ?? 0) + b);
    for (const i of lote.itens) {
      const empresa_id = achar(i);
      if (!empresa_id) continue;
      const k = `${empresa_id}|${i.mes}`;
      const a = somas.get(k) ?? { empresa_id, mes: i.mes, transacoes: null, urs: null };
      somas.set(k, { ...a, transacoes: mais(a.transacoes, i.transacoes), urs: mais(a.urs, i.urs) });
    }
    await uso.gravarUso(this.db, [...somas.values()], lote.fonte);
    const r = {
      recebidos: lote.itens.length,
      gravados: somas.size,
      empresas: new Set([...somas.values()].map((s) => s.empresa_id)).size,
      nao_encontrados: [...fora],
    };
    const meses = [...new Set(lote.itens.map((i) => i.mes))].sort();
    await this.registrar(
      fora.size ? 'aviso' : 'info',
      'uso',
      `Uso recebido (${meses.join(', ')}): ${r.empresas} empresas${fora.size ? `, ${fora.size} fora do cadastro` : ''}.`,
      { ...r, nao_encontrados: r.nao_encontrados.slice(0, 50) },
    );
    return r;
  }

  async ingerirRegistradora(lote: LoteRegistradora) {
    const { achar, fora } = await this.resolver(lote.itens);
    const itens = new Map<string, Parameters<typeof uso.gravarRegistradora>[1][number]>();
    for (const i of lote.itens) {
      const empresa_id = achar(i);
      if (!empresa_id) continue;
      const registradora = NOMES[i.registradora.toUpperCase()] ?? i.registradora.toUpperCase();
      const k = `${empresa_id}|${registradora}`;
      const a = itens.get(k);
      if (!a) {
        itens.set(k, {
          empresa_id,
          registradora,
          credencial: i.credencial,
          ultima_ur: i.ultima_ur,
          motivos: i.motivos,
          lojas: i.lojas,
          referencias: i.referencia ? [i.referencia] : [],
          dias: i.dias,
        });
        continue;
      }
      // o mesmo cliente com duas referências na registradora: soma
      const dias = new Map(a.dias.map((d) => [d.dia, d]));
      const mais = (x: number | null, y: number | null) => (x == null ? y : y == null ? x : x + y);
      for (const d of i.dias) {
        const b = dias.get(d.dia);
        dias.set(
          d.dia,
          b
            ? {
                dia: d.dia,
                parcelas: mais(b.parcelas, d.parcelas),
                parcelas_com_ur: mais(b.parcelas_com_ur, d.parcelas_com_ur),
                urs: b.urs + d.urs,
                aceitas: b.aceitas + d.aceitas,
                detalhe: somarDetalhe(b.detalhe, d.detalhe),
              }
            : d,
        );
      }
      a.dias = [...dias.values()];
      a.motivos = [...a.motivos, ...i.motivos];
      a.lojas = [...a.lojas, ...i.lojas];
      if (i.referencia) a.referencias = [...a.referencias, i.referencia];
      if (a.credencial === 'ok') a.credencial = i.credencial;
      if (i.ultima_ur && (!a.ultima_ur || Date.parse(i.ultima_ur) > Date.parse(a.ultima_ur)))
        a.ultima_ur = i.ultima_ur;
    }
    await uso.gravarRegistradora(this.db, [...itens.values()]);
    const empresas = [...new Set([...itens.values()].map((i) => i.empresa_id))];
    // o caso crítico pesa na saúde: recalcula já, sem esperar o recálculo diário
    if (empresas.length)
      await this.filaSaude.add(
        'recalcular',
        { usuarios: [], empresas },
        { removeOnComplete: 1000, removeOnFail: 5000 },
      );
    const criticas = (await this.registradoraDaCarteira()).empresas.filter((e) => e.situacao === 'critico');
    const r = { recebidos: lote.itens.length, empresas: empresas.length, nao_encontrados: [...fora] };
    await this.registrar(
      criticas.length || fora.size ? 'aviso' : 'info',
      'registradora',
      `Registradora lida: ${r.empresas} empresas, ${criticas.length} em caso crítico${fora.size ? `, ${fora.size} fora do cadastro` : ''}.`,
      { ...r, criticas: criticas.map((c) => ({ empresa: c.nome, motivo: c.critico })).slice(0, 30) },
    );
    return { ...r, ids: empresas };
  }

  /** Só vira log quando cai ou volta; a verificação roda a cada 15 min. */
  async ingerirConexoes(lote: LoteConexoes) {
    const mudaram = await painel.gravarConexoes(this.db, lote.itens);
    for (const m of mudaram) {
      const nome = m.id === 'mysql' ? 'MySQL' : 'MongoDB';
      await this.registrar(
        m.ok ? 'info' : 'erro',
        `conexao.${m.id}`,
        m.ok
          ? `${nome} voltou a responder.`
          : `Sem conexão com o ${nome}: ${m.erro ?? 'motivo não informado'}.`,
        null,
      );
    }
    return { recebidos: lote.itens.length, mudaram: mudaram.length };
  }

  async configScore(): Promise<ConfigScore> {
    return lerConfigScore(await uso.configScoreAtiva(this.db));
  }

  private desde() {
    return new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  }

  private montar(x: uso.RegistradoraDaEmpresa, c: ConfigScore) {
    const a = avaliarRegistradora(x, this.hoje(), c.registradora, c.faixas);
    const { inicio, limite } = janelaRegistradora(this.hoje(), c.registradora.carenciaDiasUteis);
    // a mesma janela da nota: os motivos somam exatamente as URs paradas
    const lidos = x.temDetalhe
      ? x.paradasPorDia
          .filter((p) => p.dia >= inicio && p.dia <= limite)
          .map((p) => ({ codigo: p.codigo, urs: p.urs, desde: p.dia, ate: p.dia as string | null }))
      : x.motivos.map((m) => ({ ...m, ate: null }));
    const motivos = new Map<
      string,
      {
        codigo: string;
        texto: string;
        acao: string;
        urs: number;
        desde: string;
        ate: string | null;
        lojas: number | null;
        maior: number | null;
        http: number[];
      }
    >();
    for (const m of lidos) {
      const t =
        MOTIVOS_REGISTRADORA[m.codigo] ?? (MOTIVOS_REGISTRADORA.outro as { texto: string; acao: string });
      const b = motivos.get(t.texto);
      motivos.set(t.texto, {
        codigo: m.codigo,
        ...t,
        urs: (b?.urs ?? 0) + m.urs,
        desde: b && b.desde < m.desde ? b.desde : m.desde,
        ate: b?.ate && m.ate && b.ate > m.ate ? b.ate : m.ate,
        lojas: null,
        maior: null,
        http: [],
      });
    }
    for (const m of motivos.values()) {
      const dela = x.lojas.filter((l) => l.codigo === m.codigo);
      if (!dela.length) continue;
      m.lojas = dela.reduce((s, l) => s + l.lojas, 0);
      m.maior = Math.max(...dela.map((l) => l.maior));
      m.http = [...new Set(dela.flatMap((l) => l.http))].sort((p, q) => p - q);
    }
    return {
      ...a,
      registradoras: x.registradoras,
      credencial: x.credencial,
      ultima_ur: x.ultima_ur,
      lido_em: x.lido_em,
      motivos: [...motivos.values()].sort((p, q) => q.urs - p.urs),
      desconto_saude: a.situacao === 'critico' ? c.registradora.descontoSaude : 0,
    };
  }

  /** Tela Registradora: todas as empresas com leitura, da pior para a melhor, e as URs por dia da carteira. */
  async registradoraDaCarteira() {
    const [carteira, regs, c] = await Promise.all([
      uso.carteira(this.db),
      uso.registradora(this.db, this.desde()),
      this.configScore(),
    ]);
    const ordem = { critico: 0, atencao: 1, sem_dados: 2, em_dia: 3 };
    const motivos = new Map<
      string,
      { texto: string; acao: string; urs: number; clientes: number; desde: string }
    >();
    const porRegistradora = new Map<
      string,
      { nome: string; clientes: number; criticos: number; urs: number; paradas: number }
    >();
    const empresas = carteira.flatMap((e) => {
      const x = regs.get(e.id);
      if (!x) return [];
      const { motivos: dela, partes, ...m } = this.montar(x, c);
      for (const y of dela) {
        const a = motivos.get(y.texto);
        motivos.set(y.texto, {
          texto: y.texto,
          acao: y.acao,
          urs: (a?.urs ?? 0) + y.urs,
          clientes: (a?.clientes ?? 0) + 1,
          desde: a && a.desde < y.desde ? a.desde : y.desde,
        });
      }
      // quem usa mais de uma entra numa linha própria ("CERC e TAG"), para o total bater
      const nome = x.registradoras.join(' e ');
      const r = porRegistradora.get(nome) ?? { nome, clientes: 0, criticos: 0, urs: 0, paradas: 0 };
      porRegistradora.set(nome, {
        nome,
        clientes: r.clientes + 1,
        criticos: r.criticos + (m.situacao === 'critico' ? 1 : 0),
        urs: r.urs + m.urs,
        paradas: r.paradas + m.paradas,
      });
      return [
        {
          id: e.id,
          nome: e.nome,
          ...m,
          motivo:
            m.critico ??
            (m.situacao === 'em_dia' || m.situacao === 'sem_dados'
              ? null
              : (dela[0]?.texto ?? [...partes].sort((a, b) => b.pontos - a.pontos)[0]?.texto ?? null)),
        },
      ];
    });
    empresas.sort((a, b) => ordem[a.situacao] - ordem[b.situacao] || b.paradas - a.paradas || b.urs - a.urs);
    const mais = (a: number | null, b: number | null) => (b == null ? a : (a ?? 0) + b);
    const dias = new Map<string, uso.RegistradoraDaEmpresa['dias'][number]>();
    for (const e of empresas)
      for (const d of regs.get(e.id)?.dias ?? []) {
        const a = dias.get(d.dia) ?? { dia: d.dia, urs: 0, aceitas: 0, parcelas: null, parcelasComUr: null };
        dias.set(d.dia, {
          dia: d.dia,
          urs: a.urs + d.urs,
          aceitas: a.aceitas + d.aceitas,
          parcelas: mais(a.parcelas, d.parcelas),
          parcelasComUr: mais(a.parcelasComUr, d.parcelasComUr),
        });
      }
    const mes = this.mesRef();
    const porMes = await uso.usoPorMes(this.db, somarMeses(mes, -5));
    const urs_por_mes = this.mesesAte(mes, 6).flatMap((m) => {
      const v = empresas.flatMap((e) => porMes.get(e.id)?.get(m)?.urs ?? []);
      return v.length ? [{ mes: m, urs: v.reduce((a, b) => a + b, 0) }] : [];
    });
    return {
      empresas,
      dias: [...dias.values()].sort((a, b) => a.dia.localeCompare(b.dia)),
      motivos: [...motivos.values()].sort((a, b) => b.urs - a.urs),
      por_registradora: [...porRegistradora.values()].sort((a, b) => b.urs - a.urs),
      urs_por_mes,
      sem_registradora: carteira.length - empresas.length,
      lido_em: await uso.ultimaLeituraRegistradora(this.db),
      carencia_dias_uteis: c.registradora.carenciaDiasUteis,
    };
  }

  /** Aba Registradora da empresa. null = não usa (ou ainda não foi lida). */
  async registradoraDaEmpresa(id: string) {
    const [regs, c] = await Promise.all([uso.registradora(this.db, this.desde(), [id]), this.configScore()]);
    const x = regs.get(id);
    return x
      ? { ...this.montar(x, c), dias: x.dias, carencia_dias_uteis: c.registradora.carenciaDiasUteis }
      : null;
  }

  /** Página de URs da empresa: tudo da aba, mais dia a dia, bandeira, meses e a demanda já escrita. */
  async paginaDeUrs(id: string) {
    const [regs, c, empresa] = await Promise.all([
      uso.registradora(this.db, this.desde(), [id]),
      this.configScore(),
      painel.obterEmpresa(this.db, id),
    ]);
    if (!empresa) return null;
    const base = { empresa: { id: empresa.id, nome: empresa.nome, nao_usa_ur: empresa.nao_usa_ur } };
    const x = regs.get(id);
    if (!x) return { ...base, registradora: null };
    const { inicio, limite } = janelaRegistradora(this.hoje(), c.registradora.carenciaDiasUteis);
    const mes = this.mesRef();
    const [bandeiras, meses, demandas] = await Promise.all([
      uso.ursPorBandeira(this.db, id, inicio, limite),
      uso.usoPorMes(this.db, somarMeses(mes, -5)),
      suporte.demandasDaRegistradora(this.db, id),
    ]);
    const m = this.montar(x, c);
    const dias = x.dias
      .filter((d) => d.dia >= inicio)
      .map((d) => {
        const doDia = x.paradasPorDia.filter((p) => p.dia === d.dia).sort((a, b) => b.urs - a.urs);
        const t = doDia[0] && (MOTIVOS_REGISTRADORA[doDia[0].codigo] ?? MOTIVOS_REGISTRADORA.outro);
        return { ...d, na_carencia: d.dia > limite, motivo: t?.texto ?? null };
      });
    const porBandeira = bandeiras.map((b) => ({ codigo: b.bandeira, nome: nomeArranjo(b.bandeira), ...b }));
    const registradora = {
      ...m,
      dias,
      carencia_dias_uteis: c.registradora.carenciaDiasUteis,
      de: inicio,
      ate: limite,
      tem_detalhe: x.temDetalhe,
      bandeiras: porBandeira,
      urs_por_mes: this.mesesAte(mes, 6).flatMap((k) => {
        const urs = meses.get(id)?.get(k)?.urs;
        return urs == null ? [] : [{ mes: k, urs }];
      }),
      consultas: x.referencias.map((r) => consultaDasParadas(r, inicio)),
    };
    return {
      ...base,
      registradora,
      demandas,
      nova_demanda: demandaDaRegistradora({
        ...registradora,
        empresa,
        referencias: x.referencias,
        dias: dias.filter((d) => !d.na_carencia),
      }),
    };
  }

  /** Transações por mês das empresas, para o ticket médio na tela TPV. */
  async transacoesDoMes(mes: string) {
    const m = await uso.usoPorMes(this.db, mes);
    return new Map([...m].map(([id, x]) => [id, x.get(mes)?.transacoes ?? null]));
  }

  mesesAte(mes: string, n: number) {
    return Array.from({ length: n }, (_, i) => somarMeses(mes, i - n + 1));
  }
}
