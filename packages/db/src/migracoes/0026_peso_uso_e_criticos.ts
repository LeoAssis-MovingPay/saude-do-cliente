import { type Kysely, sql } from 'kysely';

/**
 * - empresas.nao_usa_ur: cliente que não registra recebíveis. Fica fora da nota, dos casos críticos e da carteira.
 * - registradora_criticos: quem está em caso crítico agora e a demanda que isso abriu, para não abrir outra a
 *   cada leitura. A linha sai quando o cliente deixa de ser crítico.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE empresas ADD COLUMN nao_usa_ur boolean NOT NULL DEFAULT false;
    CREATE TABLE registradora_criticos (
      empresa_id text PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
      demanda_id text REFERENCES demandas(id) ON DELETE SET NULL,
      desde      timestamptz NOT NULL DEFAULT now()
    );
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP TABLE registradora_criticos;
    ALTER TABLE empresas DROP COLUMN nao_usa_ur;
  `.execute(db);
}
