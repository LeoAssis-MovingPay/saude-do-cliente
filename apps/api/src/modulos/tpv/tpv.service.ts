import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ConfigTpv, ExcecaoTpv, LoteTpv, NiveisTpv } from '@saude/contracts';
import { type Banco, logs, tpv } from '@saude/db';
import {
  type ClassePrioridade,
  type ConfigPrioridade,
  type NivelTpv,
  PRIORIDADE_PADRAO,
  type ResumoTpv,
  calcularPrioridade,
  diaLocal,
  nivelDoTpv,
  resumirTpv,
  somarMeses,
  ultimoMesFechado,
} from '@saude/score-engine';
import { CONFIG, type Config } from '../../config/config';
import { BANCO } from '../../infra/infra.module';
import { type UsoEmpresa, UsoService } from '../uso/uso.service';

/** O que a lista e o detalhe da empresa mostram de TPV e prioridade. */
export interface TpvEmpresa extends ResumoTpv {
  nivel: { letra: string; nome: string; peso: number } | null;
  /** Nível veio de exceção (fixado à mão), não do TPV. */
  excecao: { letra: string; motivo: string; valido_ate: string | null; criado_por: string } | null;
  /** Uso do sistema (transações e URs): é o que dá o peso quando `prioridadePor` é "uso". */
  uso: UsoEmpresa | null;
  prioridadePor: 'tpv' | 'uso';
  /** Peso que valeu na prioridade. */
  peso: number;
  prioridade: { falta: number; valor: number; classe: ClassePrioridade };
  /** Parte do TPV total da carteira no mês de referência, em %. */
  participacaoPct: number | null;
  /** Posição no ranking de TPV do mês (1 = maior). */
  posicao: number | null;
}

@Injectable()
export class TpvService {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(CONFIG) private readonly config: Config,
    private readonly usoService: UsoService,
  ) {}

  private hoje() {
    return diaLocal(new Date(), this.config.FUSO);
  }

  private async regras() {
    const r = await tpv.carregarRegras(this.db, this.hoje());
    const config: ConfigPrioridade = {
      ...PRIORIDADE_PADRAO,
      janela: r.config.janela,
      alertaQuedaPct: r.config.alertaQuedaPct,
      limites: r.config.limites,
    };
    return { ...r, prioridade: config };
  }

  /**
   * TPV, nível e prioridade de cada empresa. `scores` = score de saúde atual (null = sem dados).
   * Sem TPV informado: peso neutro (1) e sem nível.
   */
  async calcular(scores: Map<string, number | null>, historicoMeses = 4) {
    const [{ niveis, excecoes, prioridade }, uso] = await Promise.all([
      this.regras(),
      this.usoService.calcular(),
    ]);
    const mesRef = ultimoMesFechado(new Date(`${this.hoje()}T12:00:00Z`));
    const meses = await tpv.tpvPorMes(this.db, somarMeses(mesRef, -(historicoMeses - 1)));
    const excecaoDe = new Map(excecoes.filter((x) => !x.vencida).map((x) => [x.empresa_id, x]));

    // ranking e total da carteira no mês de referência (todas as empresas com TPV)
    const doMes = [...meses.entries()]
      .map(([id, m]) => [id, m.get(mesRef) ?? 0] as const)
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1]);
    const total = doMes.reduce((s, [, v]) => s + v, 0);
    const posicao = new Map(doMes.map(([id], i) => [id, i + 1]));

    const r = new Map<string, TpvEmpresa>();
    for (const [id, score] of scores) {
      const resumo = resumirTpv(meses.get(id) ?? new Map(), mesRef, prioridade);
      const x = excecaoDe.get(id);
      const nivel: NivelTpv | null = x
        ? (niveis.find((n) => n.letra === x.letra) ?? null)
        : nivelDoTpv(resumo.referencia, niveis);
      const u = uso.porEmpresa.get(id) ?? null;
      const prioridadePor = uso.regras.prioridade_por;
      const peso = (prioridadePor === 'uso' ? u?.nivel?.peso : nivel?.peso) ?? prioridade.pesoSemTpv;
      r.set(id, {
        ...resumo,
        nivel: nivel ? { letra: nivel.letra, nome: nivel.nome, peso: nivel.peso } : null,
        excecao: x
          ? { letra: x.letra, motivo: x.motivo, valido_ate: x.valido_ate, criado_por: x.criado_por }
          : null,
        uso: u,
        prioridadePor,
        peso,
        prioridade: calcularPrioridade(score, peso, prioridade),
        participacaoPct: resumo.atual && total ? Math.round((resumo.atual / total) * 1000) / 10 : null,
        posicao: posicao.get(id) ?? null,
      });
    }
    return { mesRef, porEmpresa: r, totalCarteira: total, empresasComTpv: doMes.length };
  }

  /** Últimos 12 meses de uma empresa, para o gráfico. */
  async serie(empresaId: string) {
    const mesRef = ultimoMesFechado(new Date(`${this.hoje()}T12:00:00Z`));
    const m = (await tpv.tpvPorMes(this.db, somarMeses(mesRef, -11), [empresaId])).get(empresaId);
    return Array.from({ length: 12 }, (_, i) => {
      const mes = somarMeses(mesRef, i - 11);
      return { mes, centavos: m?.get(mes) ?? null };
    });
  }

  /** Tela TPV: a carteira com 12 meses de cada empresa. */
  async carteira() {
    const { niveis, config } = await this.regras();
    const mes = ultimoMesFechado(new Date(`${this.hoje()}T12:00:00Z`));
    const meses = this.usoService.mesesAte(mes, 12);
    const [empresas, series, transacoes, ultimo_envio] = await Promise.all([
      this.usoService.carteira(),
      tpv.tpvPorMes(this.db, meses[0] as string),
      this.usoService.transacoesDoMes(mes),
      tpv.ultimoEnvio(this.db),
    ]);
    const { porEmpresa } = await this.calcular(new Map(empresas.map((e) => [e.id, null])));
    return {
      mes,
      meses,
      alerta_queda_pct: config.alertaQuedaPct,
      niveis: niveis.map((n) => ({ letra: n.letra, nome: n.nome })),
      ultimo_envio,
      empresas: empresas.flatMap((e) => {
        const t = porEmpresa.get(e.id);
        const s = series.get(e.id);
        if (!t || !s) return [];
        return [
          {
            id: e.id,
            nome: e.nome,
            nivel: t.nivel?.letra ?? null,
            fixo: !!t.excecao,
            vs_media_pct: t.vsMediaPct,
            alerta_queda: t.alertaQueda,
            transacoes: transacoes.get(e.id) ?? null,
            serie: meses.map((m) => s.get(m) ?? null),
          },
        ];
      }),
      sem_tpv: empresas.filter((e) => !series.has(e.id)).length,
    };
  }

  /** Grok/sync: TPV por mês. Soma linhas da mesma empresa e mês no lote; reenviar substitui. */
  /**
   * A rotina do servidor soma o TPV por conta própria. Se um mês que o painel já tem vier muito diferente, a regra
   * dela não é a mesma de quem mandou antes: recusa tudo, em vez de trocar o histórico calado.
   */
  private async conferir(linhas: { empresa_id: string; mes: string; centavos: number }[]) {
    const primeiro = linhas.map((l) => l.mes).sort()[0];
    if (!primeiro) return;
    const atual = await tpv.tpvPorMes(this.db, primeiro);
    const meses = new Map<string, { antes: number; agora: number }>();
    for (const l of linhas) {
      const antes = atual.get(l.empresa_id)?.get(l.mes);
      if (antes == null) continue;
      const m = meses.get(l.mes) ?? { antes: 0, agora: 0 };
      meses.set(l.mes, { antes: m.antes + antes, agora: m.agora + l.centavos });
    }
    for (const [mes, { antes, agora }] of [...meses].sort(([a], [b]) => a.localeCompare(b))) {
      const dif = antes ? Math.abs(agora - antes) / antes : 0;
      if (dif <= 0.05) continue;
      const rs = (c: number) => `R$ ${(c / 1e8).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
      throw new ConflictException({
        erro: 'tpv_diferente',
        mensagem: `TPV não trocado: ${mes} veio ${Math.round(dif * 100)}% diferente do que está no painel (${rs(antes)} no painel, ${rs(agora)} no banco)`,
      });
    }
  }

  async ingerir(lote: LoteTpv) {
    const customers = [...new Set(lote.itens.map((i) => i.customer_id).filter((c): c is string => !!c))];
    const porCustomer = await tpv.empresasPorCustomer(this.db, customers);
    const ids = [...new Set(lote.itens.map((i) => i.empresa_id).filter((c): c is string => !!c))];
    const existentes = new Set(
      ids.length
        ? (await this.db.selectFrom('empresas').select('id').where('id', 'in', ids).execute()).map(
            (e) => e.id,
          )
        : [],
    );
    const somas = new Map<
      string,
      { empresa_id: string; mes: string; centavos: number; transacoes: number | null }
    >();
    const naoEncontrados = new Set<string>();
    for (const i of lote.itens) {
      const empresa = i.empresa_id
        ? existentes.has(i.empresa_id)
          ? i.empresa_id
          : undefined
        : porCustomer.get(i.customer_id as string);
      if (!empresa) {
        naoEncontrados.add(i.empresa_id ?? `customer:${i.customer_id}`);
        continue;
      }
      const centavos = i.valor_centavos ?? Math.round((i.valor ?? 0) * 100);
      const k = `${empresa}|${i.mes}`;
      const a = somas.get(k) ?? { empresa_id: empresa, mes: i.mes, centavos: 0, transacoes: null };
      a.centavos += centavos;
      if (i.transacoes != null) a.transacoes = (a.transacoes ?? 0) + i.transacoes;
      somas.set(k, a);
    }
    if (lote.conferir) await this.conferir([...somas.values()]);
    const gravadas = await tpv.gravarTpv(this.db, [...somas.values()], lote.fonte);
    const r = {
      recebidos: lote.itens.length,
      gravados: gravadas,
      empresas: new Set([...somas.values()].map((s) => s.empresa_id)).size,
      nao_encontrados: [...naoEncontrados],
    };
    const meses = [...new Set(lote.itens.map((i) => i.mes))].sort();
    await logs
      .gravar(this.db, [
        {
          nivel: r.nao_encontrados.length ? 'aviso' : 'info',
          origem: 'tpv',
          mensagem: `TPV recebido (${meses.join(', ')}): ${r.empresas} empresas${r.nao_encontrados.length ? `, ${r.nao_encontrados.length} não ${r.nao_encontrados.length > 1 ? 'encontradas' : 'encontrada'}` : ''}.`,
          detalhes: { ...r, nao_encontrados: r.nao_encontrados.slice(0, 50) },
          enviado_por: 'painel',
        },
      ])
      .catch(() => undefined);
    return r;
  }

  /** Tela Níveis de TPV: regras, exceções e distribuição da carteira por nível. */
  async painel() {
    const { niveis, config, excecoes } = await this.regras();
    const empresas = await this.db.selectFrom('empresas').select('id').where('ativo', '=', true).execute();
    const calc = await this.calcular(new Map(empresas.map((e) => [e.id, null])));
    const distribuicao = niveis.map((n) => {
      const doNivel = [...calc.porEmpresa.values()].filter((e) => e.nivel?.letra === n.letra);
      return {
        letra: n.letra,
        empresas: doNivel.length,
        centavos: doNivel.reduce((s, e) => s + (e.atual ?? 0), 0),
      };
    });
    const semTpv = [...calc.porEmpresa.values()].filter((e) => !e.nivel).length;
    return {
      niveis: niveis.map((n) => ({
        letra: n.letra,
        nome: n.nome,
        minimo_centavos: n.minimoCentavos,
        peso: n.peso,
      })),
      config: {
        janela: config.janela,
        alerta_queda_pct: config.alertaQuedaPct,
        limites: config.limites,
        atualizado_por: config.atualizadoPor,
        atualizado_em: config.atualizadoEm,
      },
      excecoes,
      distribuicao,
      sem_tpv: semTpv,
      mes: calc.mesRef,
      total_centavos: calc.totalCarteira,
      ultimo_envio: await tpv.ultimoEnvio(this.db),
    };
  }

  async salvarNiveis(n: NiveisTpv) {
    try {
      await tpv.salvarNiveis(this.db, n);
    } catch (e) {
      const m = e instanceof Error ? /^nivel_com_excecao:(.*)$/.exec(e.message) : null;
      if (m)
        throw new BadRequestException({
          erro: 'nivel_com_excecao',
          mensagem: `Há exceção no nível ${m[1]}: remova ou mude a exceção antes.`,
        });
      throw e;
    }
    return this.painel();
  }

  async salvarConfig(c: ConfigTpv, por: string) {
    await tpv.salvarConfig(this.db, c, por);
    return this.painel();
  }

  async salvarExcecao(x: ExcecaoTpv, token: string) {
    const [empresa, nivel] = await Promise.all([
      this.db.selectFrom('empresas').select('id').where('id', '=', x.empresa_id).executeTakeFirst(),
      this.db.selectFrom('tpv_niveis').select('letra').where('letra', '=', x.letra).executeTakeFirst(),
    ]);
    if (!empresa) throw new NotFoundException({ erro: 'empresa_nao_encontrada' });
    if (!nivel) throw new BadRequestException({ erro: 'nivel_inexistente' });
    await tpv.salvarExcecao(this.db, {
      empresa_id: x.empresa_id,
      letra: x.letra,
      motivo: x.motivo,
      valido_ate: x.valido_ate ?? null,
      criado_por: x.por || token,
    });
    return this.painel();
  }

  async removerExcecao(empresaId: string) {
    if (!(await tpv.removerExcecao(this.db, empresaId)))
      throw new NotFoundException({ erro: 'excecao_nao_encontrada' });
    return this.painel();
  }
}
