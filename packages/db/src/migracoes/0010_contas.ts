import { type Kysely, sql } from 'kysely';

/**
 * Login do painel: contas internas (MovingPay) com e-mail e senha, e sessões.
 * - contas: nome, e-mail (único, minúsculo), hash da senha (scrypt), foto (data URL pequena), papel.
 *   papel 'usuario' só vê; 'admin' altera dados e gerencia as contas.
 * - sessoes: o navegador guarda um token aleatório em cookie httpOnly; aqui fica só o SHA-256 dele.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE contas (
      id              text PRIMARY KEY DEFAULT novo_id('cnt'),
      nome            text NOT NULL,
      email           text NOT NULL,
      senha_hash      text NOT NULL,
      foto            text,
      papel           text NOT NULL DEFAULT 'usuario' CHECK (papel IN ('usuario', 'admin')),
      ativo           boolean NOT NULL DEFAULT true,
      trocar_senha    boolean NOT NULL DEFAULT false,
      ultimo_login_em timestamptz,
      criado_por      text,
      criado_em       timestamptz NOT NULL DEFAULT now(),
      atualizado_em   timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX contas_email_idx ON contas (lower(email));

    CREATE TABLE sessoes (
      token_hash    text PRIMARY KEY,
      conta_id      text NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
      criada_em     timestamptz NOT NULL DEFAULT now(),
      expira_em     timestamptz NOT NULL,
      ultimo_uso_em timestamptz NOT NULL DEFAULT now(),
      ip            text,
      navegador     text
    );
    CREATE INDEX sessoes_conta_idx ON sessoes (conta_id);
    CREATE INDEX sessoes_expira_idx ON sessoes (expira_em);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE sessoes, contas;`.execute(db);
}
