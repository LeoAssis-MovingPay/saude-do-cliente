import { type Kysely, sql } from 'kysely';

/** Rotinas do modo Suporte: quando o worker leu as DSMMs no Jira pela última vez, e o erro se não conseguiu. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE suporte_rotina ADD COLUMN dsmm_lida_em timestamptz, ADD COLUMN dsmm_erro text;
    CREATE INDEX logs_origem_id ON logs (origem, id DESC);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP INDEX logs_origem_id;
    ALTER TABLE suporte_rotina DROP COLUMN dsmm_lida_em, DROP COLUMN dsmm_erro;
  `.execute(db);
}
