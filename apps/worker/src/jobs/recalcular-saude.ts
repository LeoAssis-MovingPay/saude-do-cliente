import { type Banco, type EntidadeTipo, saude, sinais, uso } from '@saude/db';
import {
  type ConfigScore,
  type LetraUso,
  type SinaisSaude,
  avaliarRegistradora,
  calcularSaude,
  diaLocal,
  diasEntre,
  indicesDeUso,
  lerConfigScore,
  mediana,
  nivelDeUso,
  semDados,
  somarMeses,
  ultimoMesFechado,
  variacaoDeUso,
} from '@saude/score-engine';

const BLOCO = 500;

/** Config ativa no banco (tabela config_score) ou a padrão do código. */
export async function configAtiva(db: Banco): Promise<ConfigScore> {
  return lerConfigScore(await uso.configScoreAtiva(db));
}

/** Leitura da registradora mais velha que isso não pesa: rotina parada não pode derrubar a saúde de ninguém. */
const VALIDADE_REGISTRADORA_DIAS = 4;

/** Queda de uso e registradora crítica de cada empresa. A mediana precisa da carteira toda. */
async function sinaisDeUso(db: Banco, agora: Date, config: ConfigScore, fuso: string) {
  const hoje = diaLocal(agora, fuso);
  const mesRef = ultimoMesFechado(new Date(`${hoje}T12:00:00Z`));
  const desde = new Date(agora.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  const [carteira, meses, regs] = await Promise.all([
    uso.carteira(db),
    uso.usoPorMes(db, somarMeses(mesRef, -3)),
    uso.registradora(db, desde),
  ]);
  const variacoes = new Map<string, number>();
  for (const { id } of carteira) {
    const m = meses.get(id);
    if (!m) continue;
    // transações; quem só tem URs informadas é comparado por elas
    for (const k of ['transacoes', 'urs'] as const) {
      const serie = new Map([...m].flatMap(([mes, v]) => (v[k] == null ? [] : [[mes, v[k] as number]])));
      const v = variacaoDeUso(serie, mesRef);
      if (v === null) continue;
      variacoes.set(id, v);
      break;
    }
  }
  const medianaCarteira = mediana([...variacoes.values()]);
  const r = new Map<string, Pick<SinaisSaude, 'variacaoUso' | 'registradoraCritica'>>();
  for (const [id, pct] of variacoes) r.set(id, { variacaoUso: { pct, medianaCarteira } });
  for (const [id, x] of regs) {
    if (diasEntre(x.lido_em, agora) > VALIDADE_REGISTRADORA_DIAS) continue;
    const a = avaliarRegistradora(x, hoje, config.registradora, config.faixas);
    if (a.situacao !== 'critico') continue;
    const motivo = a.critico ?? `Nota ${a.nota} na registradora`;
    r.set(id, { ...r.get(id), registradoraCritica: { motivo } });
  }
  return r;
}

/** Nível de uso (A a E) de cada empresa: a mesma conta da prioridade, com o nível fixo de quem tem. */
async function niveisDeUso(db: Banco, agora: Date, fuso: string): Promise<Map<string, LetraUso>> {
  const hoje = diaLocal(agora, fuso);
  const mes = ultimoMesFechado(new Date(`${hoje}T12:00:00Z`));
  const [regras, excecoes, carteira, meses] = await Promise.all([
    uso.regras(db),
    uso.excecoes(db, hoje),
    uso.carteira(db),
    uso.usoPorMes(db, mes),
  ]);
  const indices = indicesDeUso(
    carteira.map(({ id }) => {
      const u = meses.get(id)?.get(mes);
      return { id, transacoes: u?.transacoes ?? null, urs: u?.urs ?? null };
    }),
    regras.peso_transacoes,
  );
  const r = new Map<string, LetraUso>();
  for (const [id, i] of indices) {
    const n = nivelDeUso(i, regras.niveis);
    if (n) r.set(id, n.letra);
  }
  for (const x of excecoes) if (!x.vencida) r.set(x.empresa_id, x.letra as LetraUso);
  return r;
}

/**
 * Calcula e grava a saúde de um conjunto de entidades: carrega sinais em bloco (poucas consultas),
 * roda o motor puro e salva snapshot + saúde atual.
 */
export async function recalcularSaude(
  db: Banco,
  tipo: EntidadeTipo,
  ids: string[],
  agora: Date,
  config: ConfigScore,
  fuso: string,
): Promise<number> {
  const unicos = [...new Set(ids)];
  let total = 0;
  const deUso = tipo === 'empresa' && unicos.length ? await sinaisDeUso(db, agora, config, fuso) : null;
  const niveis = unicos.length ? await niveisDeUso(db, agora, fuso) : new Map<string, LetraUso>();
  for (let i = 0; i < unicos.length; i += BLOCO) {
    const bloco = unicos.slice(i, i + BLOCO);
    const mapa = await sinais.carregarSinais(db, tipo, bloco, agora, fuso);
    // o usuário pesa pelo nível da empresa dele
    const empresaDe = tipo === 'usuario' ? await saude.empresasDosUsuarios(db, bloco) : null;
    const itens = [...mapa.entries()].map(([id, base]) => {
      const nivelUso = niveis.get(empresaDe ? (empresaDe.get(id) ?? '') : id) ?? null;
      const s = { ...base, ...deUso?.get(id), nivelUso };
      const vazio = semDados(s);
      const r = calcularSaude(s, config);
      const atritoAltoAtivo = s.atritos.some(
        (a) =>
          (a.gravidade === 'alta' || a.gravidade === 'altissima') &&
          !a.resolvido &&
          diasEntre(a.ocorridoEm, agora) < config.atritos.diasAteZerar[a.gravidade],
      );
      return {
        id,
        score: vazio ? null : r.score,
        faixa: vazio ? 'sem_dados' : r.faixa,
        componentes: vazio ? [] : r.componentes,
        versaoRegras: r.versaoRegras,
        contexto: {
          temCriticoAberto: s.ticketsAbertos.some((t) => t.prioridade === 'critica'),
          temAtritoAltoAtivo: atritoAltoAtivo,
          motivoPrincipal: s.motivoPrincipal,
        },
      };
    });
    await saude.salvarSaude(db, tipo, itens, agora);
    total += itens.length;
  }
  return total;
}

/** Recalcula todas as empresas e usuários ativos, em páginas. */
export async function recalcularTodos(db: Banco, agora: Date, fuso: string) {
  const config = await configAtiva(db);
  let n = 0;
  for (const tipo of ['usuario', 'empresa'] as const) {
    for await (const ids of saude.idsAtivos(db, tipo))
      n += await recalcularSaude(db, tipo, ids, agora, config, fuso);
  }
  return n;
}
