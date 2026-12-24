import { type Kysely, sql } from 'kysely';

/** Situação da conexão com os bancos que a rotina do servidor lê (MySQL e MongoDB). Uma linha por banco. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE conexoes (
      id            text PRIMARY KEY CHECK (id IN ('mysql', 'mongodb')),
      ok            boolean NOT NULL,
      latencia_ms   integer,
      erro          text,
      -- desde quando está como está (conectado ou sem conexão)
      desde         timestamptz NOT NULL DEFAULT now(),
      verificado_em timestamptz NOT NULL DEFAULT now(),
      dados_em      timestamptz
    );
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE conexoes`.execute(db);
}
