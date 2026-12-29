import { sql } from 'kysely';
import type { Banco } from '../conexao';
import type { ContextoSaude, EntidadeTipo } from '../tipos';

export interface SaudeCalculada {
  id: string;
  /** null = sem dados (faixa 'sem_dados'): vai para saude_atual, mas não para o histórico. */
  score: number | null;
  faixa: string;
  componentes: unknown[];
  contexto: ContextoSaude;
  versaoRegras: string;
}

/**
 * Grava snapshots (histórico, alimenta os gráficos) e atualiza `saude_atual` (uma linha por entidade,
 * alimenta o lookup do Grok). Detecta mudança de faixa e calcula a tendência de 7 dias.
 */
export async function salvarSaude(db: Banco, tipo: EntidadeTipo, itens: SaudeCalculada[], calculadoEm: Date) {
  if (itens.length === 0) return;
  await db.transaction().execute(async (trx) => {
    const comScore = itens.filter((i): i is SaudeCalculada & { score: number } => i.score !== null);
    if (comScore.length)
      await trx
        .insertInto('saude_snapshots')
        .values(
          comScore.map((i) => ({
            entidade_tipo: tipo,
            entidade_id: i.id,
            calculado_em: calculadoEm,
            score: i.score,
            faixa: i.faixa,
            componentes: JSON.stringify(i.componentes),
            versao_regras: i.versaoRegras,
          })),
        )
        .onConflict((oc) => oc.columns(['entidade_tipo', 'entidade_id', 'calculado_em']).doNothing())
        .execute();

    await sql`
      INSERT INTO saude_atual AS sa
        (entidade_tipo, entidade_id, score, faixa, tendencia_7d, componentes, contexto, versao_regras, calculado_em)
      SELECT ${tipo}, t.id, t.score, t.faixa,
             coalesce(t.score - (
               SELECT s.score FROM saude_snapshots s
               WHERE s.entidade_tipo = ${tipo} AND s.entidade_id = t.id
                 AND s.calculado_em <= ${calculadoEm}::timestamptz - interval '7 days'
               ORDER BY s.calculado_em DESC LIMIT 1), 0),
             t.componentes, t.contexto, t.versao, ${calculadoEm}::timestamptz
      FROM unnest(
        ${itens.map((i) => i.id)}::text[], ${itens.map((i) => i.score)}::smallint[],
        ${itens.map((i) => i.faixa)}::text[], ${itens.map((i) => JSON.stringify(i.componentes))}::jsonb[],
        ${itens.map((i) => JSON.stringify(i.contexto))}::jsonb[], ${itens.map((i) => i.versaoRegras)}::text[]
      ) AS t(id, score, faixa, componentes, contexto, versao)
      ON CONFLICT (entidade_tipo, entidade_id) DO UPDATE SET
        faixa_anterior = CASE WHEN sa.faixa <> excluded.faixa THEN sa.faixa ELSE sa.faixa_anterior END,
        faixa_mudou_em = CASE WHEN sa.faixa <> excluded.faixa THEN excluded.calculado_em ELSE sa.faixa_mudou_em END,
        score = excluded.score,
        faixa = excluded.faixa,
        tendencia_7d = excluded.tendencia_7d,
        componentes = excluded.componentes,
        contexto = excluded.contexto,
        versao_regras = excluded.versao_regras,
        calculado_em = excluded.calculado_em`.execute(trx);
  });
}

export async function lerSaudeAtual(db: Banco, tipo: EntidadeTipo, ids: string[]) {
  if (ids.length === 0) return new Map();
  const linhas = await db
    .selectFrom('saude_atual')
    .selectAll()
    .where('entidade_tipo', '=', tipo)
    .where('entidade_id', 'in', ids)
    .execute();
  return new Map(linhas.map((l) => [l.entidade_id, l]));
}

/** Entidades que mudaram de faixa desde um instante (rotina diária do Grok). */
export async function mudancasDeFaixa(db: Banco, desde: Date) {
  return db
    .selectFrom('saude_atual')
    .select(['entidade_tipo', 'entidade_id', 'score', 'faixa', 'faixa_anterior', 'faixa_mudou_em'])
    .where('faixa_mudou_em', '>', desde)
    .orderBy('faixa_mudou_em')
    .limit(5000)
    .execute();
}

/** Histórico para os gráficos: último snapshot de cada dia no período. */
export async function historicoDiario(
  db: Banco,
  tipo: EntidadeTipo,
  id: string,
  desde: Date,
  fuso = 'America/Sao_Paulo',
) {
  const r = await sql<{ dia: string; score: number }>`
    SELECT DISTINCT ON (dia) (calculado_em AT TIME ZONE ${fuso})::date::text AS dia, score
    FROM saude_snapshots
    WHERE entidade_tipo = ${tipo} AND entidade_id = ${id} AND calculado_em >= ${desde}
    ORDER BY dia, calculado_em DESC`.execute(db);
  return r.rows;
}

/** IDs ativos para o recálculo diário completo, em páginas. */
export async function* idsAtivos(db: Banco, tipo: EntidadeTipo, pagina = 1000): AsyncGenerator<string[]> {
  let ultimo = '';
  const tabela = tipo === 'empresa' ? 'empresas' : 'usuarios';
  while (true) {
    const linhas = await db
      .selectFrom(tabela)
      .select('id')
      .where('ativo', '=', true)
      .where('id', '>', ultimo)
      .orderBy('id')
      .limit(pagina)
      .execute();
    if (linhas.length === 0) return;
    yield linhas.map((l) => l.id);
    ultimo = linhas[linhas.length - 1]?.id ?? ultimo;
  }
}

export async function empresasDosUsuarios(db: Banco, ids: string[]): Promise<Map<string, string>> {
  const r = await db.selectFrom('usuarios').select(['id', 'empresa_id']).where('id', 'in', ids).execute();
  return new Map(r.map((u) => [u.id, u.empresa_id]));
}
