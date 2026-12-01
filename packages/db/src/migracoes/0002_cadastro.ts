import { type Kysely, sql } from 'kysely';

/**
 * Cadastro:
 * - empresas.customer_id: o customers_id do sistema da MovingPay, chave das importações por planilha;
 * - grupos podem existir sem empresa (vindos do Chatwoot, aguardando alguém associar na tela);
 * - grupos guardam a conversa do Chatwoot.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE empresas ADD COLUMN customer_id text UNIQUE;
    ALTER TABLE empresas ADD COLUMN atualizado_em timestamptz NOT NULL DEFAULT now();
    ALTER TABLE usuarios ADD COLUMN atualizado_em timestamptz NOT NULL DEFAULT now();
    ALTER TABLE grupos ALTER COLUMN empresa_id DROP NOT NULL;
    ALTER TABLE grupos ADD COLUMN chatwoot_conversation_id bigint;
    ALTER TABLE grupos ADD COLUMN atualizado_em timestamptz NOT NULL DEFAULT now();
    CREATE INDEX grupos_sem_empresa_idx ON grupos (criado_em) WHERE empresa_id IS NULL;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP INDEX IF EXISTS grupos_sem_empresa_idx;
    ALTER TABLE grupos DROP COLUMN atualizado_em, DROP COLUMN chatwoot_conversation_id;
    DELETE FROM grupos WHERE empresa_id IS NULL;
    ALTER TABLE grupos ALTER COLUMN empresa_id SET NOT NULL;
    ALTER TABLE usuarios DROP COLUMN atualizado_em;
    ALTER TABLE empresas DROP COLUMN atualizado_em, DROP COLUMN customer_id;
  `.execute(db);
}
