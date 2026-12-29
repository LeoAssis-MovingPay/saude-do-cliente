import { type Kysely, sql } from 'kysely';

/** Rotina de encerramento: por que uma conversa saiu de Sem resposta e a sugestão de concluir uma demanda. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE conversas_espera
      ADD COLUMN encerrada_em timestamptz,
      ADD COLUMN encerrada_motivo text,
      ADD COLUMN encerrada_texto text,
      -- alguém pôs de volta na lista: a rotina não tira de novo enquanto o cliente não escrever
      ADD COLUMN reaberta_msg text;
    ALTER TABLE demandas ADD COLUMN encerrar jsonb;
    ALTER TABLE suporte_rotina
      ADD COLUMN revisao_em timestamptz,
      ADD COLUMN revisao_pedido_em timestamptz;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE suporte_rotina DROP COLUMN revisao_em, DROP COLUMN revisao_pedido_em;
    ALTER TABLE demandas DROP COLUMN encerrar;
    ALTER TABLE conversas_espera DROP COLUMN encerrada_em, DROP COLUMN encerrada_motivo,
      DROP COLUMN encerrada_texto, DROP COLUMN reaberta_msg;
  `.execute(db);
}
