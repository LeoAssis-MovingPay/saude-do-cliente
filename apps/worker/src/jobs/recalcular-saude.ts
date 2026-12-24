import { type Banco, type EntidadeTipo, saude, sinais, uso } from '@saude/db';
import {
  type ConfigScore,
  type SinaisSaude,
  avaliarRegistradora,
  calcularSaude,
  diaLocal,
  diasEntre,
  lerConfigScore,
  mediana,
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
  for (let i = 0; i < unicos.length; i += BLOCO) {
    const bloco = unicos.slice(i, i + BLOCO);
    const mapa = await sinais.carregarSinais(db, tipo, bloco, agora, fuso);
    const itens = [...mapa.entries()].map(([id, base]) => {
      const s = { ...base, ...deUso?.get(id) };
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
