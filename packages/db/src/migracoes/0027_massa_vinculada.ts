import { type Kysely, sql } from 'kysely';

/**
 * problemas_massa.vinculado_a: assunto diferente, mesma causa. O arquivado aponta para o problema principal, e
 * demanda nova do assunto dele passa a contar lá. Sempre um nível só: quem é vinculado não recebe vínculo.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE problemas_massa
      ADD COLUMN vinculado_a text REFERENCES problemas_massa(id) ON DELETE SET NULL,
      ADD CONSTRAINT problemas_massa_vinculo_check CHECK (vinculado_a <> id);
    CREATE INDEX problemas_massa_vinculado_a ON problemas_massa (vinculado_a) WHERE vinculado_a IS NOT NULL;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE problemas_massa DROP COLUMN vinculado_a`.execute(db);
}
