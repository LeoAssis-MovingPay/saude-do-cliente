import { type Kysely, sql } from 'kysely';

/**
 * Jira com SUP e DSMM separados:
 * - tickets ganham área (suporte | dev), natureza (suporte | bug | pedido | outro), tipo e status do Jira,
 *   resolução, organizações e de onde veio a empresa;
 * - ticket_vinculos: links do Jira (SUP↔DSMM, DSMM↔DSMM), tratados como grafo sem direção;
 * - ticket_empresas: quais empresas cada ticket afeta (direto ou pelos vínculos), recalculada a cada lote.
 * - pendências passam a aceitar ticket (SUP sem empresa).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE tickets
      ADD COLUMN area text NOT NULL DEFAULT 'suporte' CHECK (area IN ('suporte', 'dev')),
      ADD COLUMN natureza text NOT NULL DEFAULT 'suporte' CHECK (natureza IN ('suporte', 'bug', 'pedido', 'outro')),
      ADD COLUMN tipo text,
      ADD COLUMN status_jira text,
      ADD COLUMN resolucao text,
      ADD COLUMN organizacoes jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN empresa_origem text;

    UPDATE tickets SET area = 'dev', natureza = 'bug' WHERE split_part(chave, '-', 1) IN ('DSMM', 'DSM');

    CREATE TABLE ticket_vinculos (
      de    text NOT NULL,
      para  text NOT NULL,
      tipo  text,
      PRIMARY KEY (de, para)
    );
    CREATE INDEX ticket_vinculos_para_idx ON ticket_vinculos (para);
    INSERT INTO ticket_vinculos (de, para, tipo)
      SELECT t.chave, d, 'relates to' FROM tickets t, unnest(t.dsmm_vinculados) d ON CONFLICT DO NOTHING;

    CREATE TABLE ticket_empresas (
      chave      text NOT NULL,
      empresa_id text NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
      via        text NOT NULL, -- direto | vinculo
      PRIMARY KEY (chave, empresa_id)
    );
    CREATE INDEX ticket_empresas_empresa_idx ON ticket_empresas (empresa_id);

    CREATE INDEX tickets_area_status_idx ON tickets (area, status);

    ALTER TABLE pendencias_cadastro DROP CONSTRAINT pendencias_cadastro_tipo_check;
    ALTER TABLE pendencias_cadastro ADD CONSTRAINT pendencias_cadastro_tipo_check
      CHECK (tipo IN ('empresa', 'grupo', 'usuario', 'ticket'));
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DELETE FROM pendencias_cadastro WHERE tipo = 'ticket';
    ALTER TABLE pendencias_cadastro DROP CONSTRAINT pendencias_cadastro_tipo_check;
    ALTER TABLE pendencias_cadastro ADD CONSTRAINT pendencias_cadastro_tipo_check
      CHECK (tipo IN ('empresa', 'grupo', 'usuario'));
    DROP TABLE IF EXISTS ticket_empresas;
    DROP TABLE IF EXISTS ticket_vinculos;
    DROP INDEX IF EXISTS tickets_area_status_idx;
    ALTER TABLE tickets DROP COLUMN area, DROP COLUMN natureza, DROP COLUMN tipo, DROP COLUMN status_jira,
      DROP COLUMN resolucao, DROP COLUMN organizacoes, DROP COLUMN empresa_origem;
  `.execute(db);
}
