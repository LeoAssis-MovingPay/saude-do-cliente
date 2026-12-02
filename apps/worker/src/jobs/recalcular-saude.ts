import { type Banco, type EntidadeTipo, saude, sinais } from '@saude/db';
import { CONFIG_PADRAO, type ConfigScore, calcularSaude, diasEntre, semDados } from '@saude/score-engine';

const BLOCO = 500;

/** Config ativa no banco (tabela config_score) ou a padrão do código. */
export async function configAtiva(db: Banco): Promise<ConfigScore> {
  const r = await db.selectFrom('config_score').select('config').where('ativa', '=', true).executeTakeFirst();
  return r ? ({ ...CONFIG_PADRAO, ...(r.config as Partial<ConfigScore>) } as ConfigScore) : CONFIG_PADRAO;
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
  for (let i = 0; i < unicos.length; i += BLOCO) {
    const bloco = unicos.slice(i, i + BLOCO);
    const mapa = await sinais.carregarSinais(db, tipo, bloco, agora, fuso);
    const itens = [...mapa.entries()].map(([id, s]) => {
      const vazio = semDados(s);
      const r = calcularSaude(s, config);
      const atritoAltoAtivo = s.atritos.some(
        (a) =>
          a.gravidade === 'alta' &&
          !a.resolvido &&
          diasEntre(a.ocorridoEm, agora) < config.atritos.diasAteZerar.alta,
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
