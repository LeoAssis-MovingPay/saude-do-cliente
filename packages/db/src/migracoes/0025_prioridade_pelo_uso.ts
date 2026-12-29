import { type Kysely, sql } from 'kysely';

/** A prioridade é pelo uso do sistema (transações e URs), não mais pelo TPV. Quem já trocou não muda nada. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`UPDATE uso_config SET regras = regras || '{"prioridade_por": "uso"}'::jsonb
            WHERE regras->>'prioridade_por' = 'tpv'`.execute(db);
}

/** Não dá para saber quem estava em TPV: a volta é pela tela Regras. */
export async function down(): Promise<void> {}
