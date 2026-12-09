import { type Kysely, sql } from 'kysely';

/**
 * - empresas.interna: empresa da própria MovingPay (teste, homologação, grupos internos). Sai da lista
 *   principal, da visão geral e da prioridade; aparece na aba "Internas" de Empresas.
 * - empresas.oculta_motivo: por que a empresa foi ocultada (ex.: "Sem interação").
 * - sugestões ganham o tipo 'elogio' (elogio ou feedback do cliente, sempre aprovado por uma pessoa);
 *   o elogio aprovado guarda de qual sugestão veio.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE empresas
      ADD COLUMN interna boolean NOT NULL DEFAULT false,
      ADD COLUMN oculta_motivo text;

    ALTER TABLE sugestoes DROP CONSTRAINT IF EXISTS sugestoes_tipo_check;
    ALTER TABLE sugestoes ADD CONSTRAINT sugestoes_tipo_check
      CHECK (tipo IN ('atrito', 'vinculo', 'motivo', 'elogio'));
    CREATE INDEX IF NOT EXISTS sugestoes_decididas_idx ON sugestoes (decidida_em DESC) WHERE status <> 'pendente';

    ALTER TABLE elogios ADD COLUMN sugestao_id text REFERENCES sugestoes(id);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE elogios DROP COLUMN sugestao_id;
    DROP INDEX IF EXISTS sugestoes_decididas_idx;
    DELETE FROM sugestoes WHERE tipo = 'elogio';
    ALTER TABLE sugestoes DROP CONSTRAINT sugestoes_tipo_check;
    ALTER TABLE sugestoes ADD CONSTRAINT sugestoes_tipo_check CHECK (tipo IN ('atrito', 'vinculo', 'motivo'));
    ALTER TABLE empresas DROP COLUMN oculta_motivo, DROP COLUMN interna;
  `.execute(db);
}
