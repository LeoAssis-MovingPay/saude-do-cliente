import { type Kysely, sql } from 'kysely';

/**
 * Links por e-mail: convite (criar a senha) e redefinição (esqueci a senha).
 * Só o SHA-256 do token fica aqui; cada link vale uma vez e até expira_em.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE tokens_conta (
      token_hash text PRIMARY KEY,
      conta_id   text NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
      tipo       text NOT NULL CHECK (tipo IN ('convite', 'redefinir')),
      expira_em  timestamptz NOT NULL,
      usado_em   timestamptz,
      criado_por text,
      criado_em  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX tokens_conta_conta_idx ON tokens_conta (conta_id);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE tokens_conta;`.execute(db);
}
