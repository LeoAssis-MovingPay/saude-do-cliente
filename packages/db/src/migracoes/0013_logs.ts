import { type Kysely, sql } from 'kysely';

/**
 * Logs: o que roda em volta do painel (Grok, envios de WhatsApp/Jira/TPV, servidor) conta o que fez e o
 * que deu erro. Aparece na tela Logs. Guarda 90 dias (a limpeza roda junto com as gravações).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE logs (
      id bigserial PRIMARY KEY,
      nivel text NOT NULL CHECK (nivel IN ('info', 'aviso', 'erro')),
      origem text NOT NULL,
      mensagem text NOT NULL,
      detalhes jsonb,
      enviado_por text,
      ocorrido_em timestamptz NOT NULL DEFAULT now(),
      recebido_em timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX logs_ocorrido ON logs (ocorrido_em DESC, id DESC);
    CREATE INDEX logs_origem ON logs (origem, ocorrido_em DESC);
    CREATE INDEX logs_nivel ON logs (nivel, ocorrido_em DESC);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE logs;`.execute(db);
}
