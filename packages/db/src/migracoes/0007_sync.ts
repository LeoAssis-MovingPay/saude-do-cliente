import { type Kysely, sql } from 'kysely';

/**
 * Fase 0 do sync agendado (Chatwoot e Jira lidos direto pelo painel, sem LLM):
 * - sync_cursores: até onde cada fonte já foi lida;
 * - sync_conversas: última mensagem vista por conversa do Chatwoot;
 * - sync_execucoes: cada rodada de cada fonte (agendada, manual ou backfill), com contagens;
 * - equipe_interna: telefones do suporte (mensagens deles são lado "suporte");
 * - empresas_apelidos: nomes alternativos para achar a empresa por texto (grupo, título do DSMM);
 * - atendimentos.motivo_origem: de onde veio o motivo (palavra_chave < bot < manual), para um sync
 *   automático não sobrescrever o que o Grok ou uma pessoa decidiram.
 * (pendencias_cadastro.tipo já aceita 'ticket' desde a 0006.)
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE sync_cursores (
      fonte         text PRIMARY KEY,
      cursor        jsonb NOT NULL DEFAULT '{}'::jsonb,
      atualizado_em timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE sync_conversas (
      chatwoot_conversation_id bigint PRIMARY KEY,
      ultimo_message_id        bigint,
      ultima_atividade_em      timestamptz
    );

    CREATE TABLE sync_execucoes (
      id             text PRIMARY KEY DEFAULT novo_id('syn'),
      ciclo_id       text NOT NULL,
      fonte          text NOT NULL,
      gatilho        text NOT NULL CHECK (gatilho IN ('agendado', 'manual', 'backfill')),
      simulado       boolean NOT NULL,
      iniciado_em    timestamptz NOT NULL DEFAULT now(),
      finalizado_em  timestamptz,
      status         text NOT NULL DEFAULT 'rodando'
                     CHECK (status IN ('rodando', 'ok', 'parcial', 'erro', 'pulado')),
      contagens      jsonb NOT NULL DEFAULT '{}'::jsonb,
      pares_afetados int NOT NULL DEFAULT 0,
      erro           text
    );
    CREATE INDEX sync_execucoes_fonte_idx ON sync_execucoes (fonte, iniciado_em DESC);
    CREATE INDEX sync_execucoes_ciclo_idx ON sync_execucoes (ciclo_id);
    CREATE INDEX sync_execucoes_rodando_idx ON sync_execucoes (iniciado_em) WHERE status = 'rodando';

    CREATE TABLE equipe_interna (
      telefone  text PRIMARY KEY,
      nome      text,
      origem    text NOT NULL DEFAULT 'manual',
      criado_em timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE empresas_apelidos (
      empresa_id text NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
      apelido    text NOT NULL,
      PRIMARY KEY (empresa_id, apelido)
    );
    CREATE INDEX empresas_apelidos_apelido_idx ON empresas_apelidos (apelido);

    ALTER TABLE atendimentos ADD COLUMN motivo_origem text NOT NULL DEFAULT 'bot'
      CHECK (motivo_origem IN ('palavra_chave', 'bot', 'manual'));
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE atendimentos DROP COLUMN IF EXISTS motivo_origem;
    DROP TABLE IF EXISTS empresas_apelidos;
    DROP TABLE IF EXISTS equipe_interna;
    DROP TABLE IF EXISTS sync_execucoes;
    DROP TABLE IF EXISTS sync_conversas;
    DROP TABLE IF EXISTS sync_cursores;
  `.execute(db);
}
