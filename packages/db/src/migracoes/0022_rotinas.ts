import { type Kysely, sql } from 'kysely';

/** Atualizações que a rotina do servidor faz (TPV e registradora): pedido pela tela, andamento e resultado. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE rotinas (
      id            text PRIMARY KEY CHECK (id IN ('tpv', 'registradora')),
      pedido_em     timestamptz,
      pedido_por    text,
      -- pedido de "atualizar tudo": relê do zero
      completo      boolean NOT NULL DEFAULT false,
      inicio_em     timestamptz,
      atualizado_em timestamptz,
      fim_em        timestamptz,
      ok            boolean,
      ok_em         timestamptz,
      progresso     smallint CHECK (progresso BETWEEN 0 AND 100),
      mensagem      text
    );
    INSERT INTO rotinas (id) VALUES ('tpv'), ('registradora');
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE rotinas`.execute(db);
}
