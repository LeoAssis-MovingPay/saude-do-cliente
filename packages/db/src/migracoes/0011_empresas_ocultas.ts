import { type Kysely, sql } from 'kysely';

/**
 * Empresa oculta: continua no banco, no cálculo e na tela "Empresas ocultas", mas sai da lista de
 * empresas e da visão geral (ex.: contas de teste ou que o time não acompanha).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE empresas
      ADD COLUMN oculta boolean NOT NULL DEFAULT false,
      ADD COLUMN oculta_em timestamptz,
      ADD COLUMN oculta_por text;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE empresas DROP COLUMN oculta, DROP COLUMN oculta_em, DROP COLUMN oculta_por;`.execute(
    db,
  );
}
