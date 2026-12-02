import { sql } from 'kysely';
import type { Banco } from '../conexao';
import type { GatilhoSync, StatusSync } from '../tipos';

/** Registra o começo de uma execução (uma fonte num ciclo). */
export async function iniciarExecucao(
  db: Banco,
  e: { ciclo_id: string; fonte: string; gatilho: GatilhoSync; simulado: boolean },
) {
  const r = await db
    .insertInto('sync_execucoes')
    .values({ ...e, contagens: JSON.stringify({}) })
    .returning('id')
    .executeTakeFirstOrThrow();
  return r.id;
}

export async function finalizarExecucao(
  db: Banco,
  id: string,
  f: {
    status: Exclude<StatusSync, 'rodando'>;
    contagens?: Record<string, unknown>;
    pares_afetados?: number;
    erro?: string | null;
  },
) {
  await db
    .updateTable('sync_execucoes')
    .set({
      status: f.status,
      finalizado_em: new Date(),
      contagens: JSON.stringify(f.contagens ?? {}),
      pares_afetados: f.pares_afetados ?? 0,
      erro: f.erro ?? null,
    })
    .where('id', '=', id)
    .execute();
}

/** Quem não conseguiu o lock da fonte (outra execução em andamento) registra "pulado" e sai. */
export async function registrarPulado(
  db: Banco,
  e: { ciclo_id: string; fonte: string; gatilho: GatilhoSync; simulado: boolean },
  motivo: string,
) {
  await db
    .insertInto('sync_execucoes')
    .values({
      ...e,
      status: 'pulado',
      finalizado_em: new Date(),
      contagens: JSON.stringify({}),
      erro: motivo,
    })
    .execute();
}

/** Vigia: execução "rodando" há mais de `minutos` (worker caiu, travou) fecha como erro. */
export async function fecharTravadas(db: Banco, minutos: number): Promise<number> {
  const r = await sql<{ id: string }>`
    UPDATE sync_execucoes
       SET status = 'erro', finalizado_em = now(), erro = ${`sem resposta há mais de ${minutos} min (vigia)`}
     WHERE status = 'rodando' AND iniciado_em < now() - make_interval(mins => ${minutos})
    RETURNING id`.execute(db);
  return r.rows.length;
}

export async function lerCursor(db: Banco, fonte: string): Promise<Record<string, unknown> | null> {
  const r = await db
    .selectFrom('sync_cursores')
    .select('cursor')
    .where('fonte', '=', fonte)
    .executeTakeFirst();
  return (r?.cursor as Record<string, unknown> | undefined) ?? null;
}

export async function gravarCursor(db: Banco, fonte: string, cursor: Record<string, unknown>) {
  await db
    .insertInto('sync_cursores')
    .values({ fonte, cursor: JSON.stringify(cursor) })
    .onConflict((oc) =>
      oc.column('fonte').doUpdateSet({ cursor: JSON.stringify(cursor), atualizado_em: new Date() }),
    )
    .execute();
}

/** Telefones do suporte vindos da configuração entram na equipe interna (não apaga os cadastrados à mão). */
export async function garantirEquipeInterna(db: Banco, telefones: string[], origem = 'config') {
  if (telefones.length === 0) return;
  await db
    .insertInto('equipe_interna')
    .values(telefones.map((telefone) => ({ telefone, origem })))
    .onConflict((oc) => oc.column('telefone').doNothing())
    .execute();
}

/** Para a tela/rota de status: última execução e cursor por fonte, pendências abertas por tipo. Sem dados de cliente. */
export async function resumoStatus(db: Banco, fontes: string[]) {
  const [ultimas, cursores, pendencias, rodando] = await Promise.all([
    sql<{
      fonte: string;
      id: string;
      ciclo_id: string;
      gatilho: string;
      simulado: boolean;
      status: string;
      iniciado_em: Date;
      finalizado_em: Date | null;
      contagens: Record<string, unknown>;
      pares_afetados: number;
      erro: string | null;
    }>`
      SELECT DISTINCT ON (fonte) fonte, id, ciclo_id, gatilho, simulado, status, iniciado_em, finalizado_em,
             contagens, pares_afetados, erro
        FROM sync_execucoes
       ORDER BY fonte, iniciado_em DESC`.execute(db),
    db.selectFrom('sync_cursores').select(['fonte', 'cursor', 'atualizado_em']).execute(),
    db
      .selectFrom('pendencias_cadastro')
      .select(['tipo', sql<number>`count(*)::int`.as('n')])
      .where('status', '=', 'aberta')
      .groupBy('tipo')
      .execute(),
    db
      .selectFrom('sync_execucoes')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('status', '=', 'rodando')
      .executeTakeFirst(),
  ]);
  const ultima = new Map(ultimas.rows.map((u) => [u.fonte, u]));
  const cursor = new Map(cursores.map((c) => [c.fonte, c]));
  return {
    fontes: [...new Set([...fontes, '_ciclo'])].map((f) => ({
      fonte: f,
      ultima_execucao: ultima.get(f) ?? null,
      cursor: cursor.get(f)?.cursor ?? null,
      cursor_atualizado_em: cursor.get(f)?.atualizado_em ?? null,
    })),
    pendencias_por_tipo: Object.fromEntries(pendencias.map((p) => [p.tipo, p.n])) as Record<string, number>,
    execucoes_rodando: rodando?.n ?? 0,
  };
}

export function listarExecucoes(db: Banco, limite: number) {
  return db.selectFrom('sync_execucoes').selectAll().orderBy('iniciado_em', 'desc').limit(limite).execute();
}
