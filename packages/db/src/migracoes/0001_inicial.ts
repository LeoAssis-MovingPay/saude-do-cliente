import { type Kysely, sql } from 'kysely';

/**
 * Esquema inicial.
 * - Eventos de alto volume (`mensagens`) são particionados por mês; partições criadas por `garantir_particoes_mensais`.
 * - O score lê `metricas_diarias` (uma linha por empresa/usuário/dia), nunca `mensagens`.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;

    CREATE OR REPLACE FUNCTION novo_id(prefixo text) RETURNS text
      LANGUAGE sql VOLATILE AS $$ SELECT prefixo || '_' || replace(gen_random_uuid()::text, '-', '') $$;

    -- ---------- Cadastro ----------
    CREATE TABLE empresas (
      id               text PRIMARY KEY DEFAULT novo_id('emp'),
      nome             text NOT NULL,
      cnpj             text UNIQUE,
      responsavel      text,
      jira_organizacao text UNIQUE,
      ativo            boolean NOT NULL DEFAULT true,
      criado_em        timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE usuarios (
      id                  text PRIMARY KEY DEFAULT novo_id('usr'),
      empresa_id          text NOT NULL REFERENCES empresas(id),
      nome                text NOT NULL,
      area                text,
      telefone            text UNIQUE,
      email               text,
      jira_account_id     text UNIQUE,
      chatwoot_contact_id bigint UNIQUE,
      ativo               boolean NOT NULL DEFAULT true,
      criado_em           timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX usuarios_empresa_idx ON usuarios (empresa_id);
    CREATE INDEX usuarios_email_idx ON usuarios (lower(email));

    CREATE TABLE grupos (
      jid        text PRIMARY KEY,
      empresa_id text NOT NULL REFERENCES empresas(id),
      nome       text,
      criado_em  timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE motivos (
      codigo    text PRIMARY KEY,
      descricao text NOT NULL,
      ativo     boolean NOT NULL DEFAULT true
    );

    -- ---------- Ingestão ----------
    CREATE TABLE lotes_ingestao (
      lote_id     text PRIMARY KEY,
      fonte       text NOT NULL CHECK (fonte IN ('whatsapp', 'jira')),
      recebido_em timestamptz NOT NULL DEFAULT now(),
      resumo      jsonb NOT NULL
    );

    CREATE TABLE mensagens (
      msg_id          text NOT NULL,
      enviada_em      timestamptz NOT NULL,
      conversa_id     text NOT NULL,
      atendimento_ref text NOT NULL,
      telefone        text NOT NULL,
      lado            text NOT NULL CHECK (lado IN ('cliente', 'suporte')),
      usuario_id      text,
      empresa_id      text,
      responde_a      text,
      recebido_em     timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (msg_id, enviada_em)
    ) PARTITION BY RANGE (enviada_em);
    CREATE TABLE mensagens_default PARTITION OF mensagens DEFAULT;
    CREATE INDEX mensagens_atendimento_idx ON mensagens (atendimento_ref);
    CREATE INDEX mensagens_usuario_idx ON mensagens (usuario_id, enviada_em);
    CREATE INDEX mensagens_empresa_idx ON mensagens (empresa_id, enviada_em);

    CREATE TABLE atendimentos (
      atendimento_ref          text PRIMARY KEY,
      conversa_id              text NOT NULL,
      chatwoot_conversation_id bigint,
      empresa_id               text REFERENCES empresas(id),
      usuario_id               text REFERENCES usuarios(id),
      motivo                   text NOT NULL REFERENCES motivos(codigo),
      motivo_confianca         real,
      resumo                   text,
      status                   text NOT NULL CHECK (status IN ('aberto', 'resolvido')),
      inicio_em                timestamptz,
      primeira_resposta_em     timestamptz,
      primeira_resposta_seg    integer,
      mensagens_cliente        integer NOT NULL DEFAULT 0,
      atualizado_em            timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX atendimentos_empresa_idx ON atendimentos (empresa_id, inicio_em);
    CREATE INDEX atendimentos_usuario_idx ON atendimentos (usuario_id, inicio_em);

    CREATE TABLE tickets (
      chave                text PRIMARY KEY,
      empresa_id           text REFERENCES empresas(id),
      usuario_id           text REFERENCES usuarios(id),
      resumo               text,
      prioridade           text NOT NULL CHECK (prioridade IN ('critica', 'alta', 'media', 'baixa')),
      status               text NOT NULL CHECK (status IN ('aberto', 'aguardando_cliente', 'resolvido', 'cancelado')),
      criado_em            timestamptz NOT NULL,
      primeira_resposta_em timestamptz,
      resolvido_em         timestamptz,
      reaberturas          integer NOT NULL DEFAULT 0,
      dsmm_vinculados      text[] NOT NULL DEFAULT '{}',
      motivo               text REFERENCES motivos(codigo),
      atualizado_em        timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX tickets_empresa_idx ON tickets (empresa_id, status);
    CREATE INDEX tickets_usuario_idx ON tickets (usuario_id, status);
    CREATE INDEX tickets_criado_idx ON tickets (criado_em);

    -- ---------- Julgamento humano ----------
    CREATE TABLE sugestoes (
      id           text PRIMARY KEY DEFAULT novo_id('sug'),
      chave        text NOT NULL UNIQUE,
      tipo         text NOT NULL CHECK (tipo IN ('atrito', 'vinculo', 'motivo')),
      status       text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovada', 'rejeitada')),
      empresa_id   text REFERENCES empresas(id),
      confianca    real,
      payload      jsonb NOT NULL,
      criada_em    timestamptz NOT NULL DEFAULT now(),
      decidida_em  timestamptz,
      decidida_por text
    );
    CREATE INDEX sugestoes_pendentes_idx ON sugestoes (criada_em) WHERE status = 'pendente';

    CREATE TABLE atritos (
      id           text PRIMARY KEY DEFAULT novo_id('atr'),
      empresa_id   text NOT NULL REFERENCES empresas(id),
      usuario_id   text REFERENCES usuarios(id),
      tipo         text NOT NULL,
      gravidade    text NOT NULL CHECK (gravidade IN ('baixa', 'media', 'alta')),
      titulo       text NOT NULL,
      descricao    text,
      referencia   text,
      ocorrido_em  timestamptz NOT NULL,
      resolvido_em timestamptz,
      origem       text NOT NULL CHECK (origem IN ('manual', 'grok')),
      sugestao_id  text REFERENCES sugestoes(id),
      criado_por   text NOT NULL,
      criado_em    timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX atritos_empresa_idx ON atritos (empresa_id, ocorrido_em DESC);

    CREATE TABLE ajustes_manuais (
      id         text PRIMARY KEY DEFAULT novo_id('aju'),
      empresa_id text NOT NULL REFERENCES empresas(id),
      usuario_id text REFERENCES usuarios(id),
      valor      smallint NOT NULL CHECK (valor BETWEEN -5 AND 5),
      nota       text NOT NULL,
      criado_por text NOT NULL,
      criado_em  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX ajustes_empresa_idx ON ajustes_manuais (empresa_id, usuario_id, criado_em DESC);

    CREATE TABLE notas (
      id         text PRIMARY KEY DEFAULT novo_id('not'),
      empresa_id text NOT NULL REFERENCES empresas(id),
      usuario_id text REFERENCES usuarios(id),
      texto      text NOT NULL,
      autor      text NOT NULL,
      criado_em  timestamptz NOT NULL DEFAULT now()
    );

    -- ---------- Agregados e saúde ----------
    -- usuario_id = '_sem_vinculo' agrega mensagens de números ainda não vinculados (contam só na empresa).
    CREATE TABLE metricas_diarias (
      empresa_id                 text NOT NULL REFERENCES empresas(id),
      usuario_id                 text NOT NULL,
      dia                        date NOT NULL,
      mensagens_cliente          integer NOT NULL DEFAULT 0,
      atendimentos               integer NOT NULL DEFAULT 0,
      tickets_criados            integer NOT NULL DEFAULT 0,
      soma_primeira_resposta_seg bigint NOT NULL DEFAULT 0,
      n_primeira_resposta        integer NOT NULL DEFAULT 0,
      motivos                    jsonb NOT NULL DEFAULT '{}',
      atualizado_em              timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, usuario_id, dia)
    );
    CREATE INDEX metricas_dia_idx ON metricas_diarias (dia);

    CREATE TABLE config_score (
      versao    text PRIMARY KEY,
      config    jsonb NOT NULL,
      ativa     boolean NOT NULL DEFAULT false,
      criada_em timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX config_score_uma_ativa ON config_score (ativa) WHERE ativa;

    CREATE TABLE saude_snapshots (
      entidade_tipo text NOT NULL CHECK (entidade_tipo IN ('empresa', 'usuario')),
      entidade_id   text NOT NULL,
      calculado_em  timestamptz NOT NULL,
      score         smallint NOT NULL,
      faixa         text NOT NULL,
      componentes   jsonb NOT NULL,
      versao_regras text NOT NULL,
      PRIMARY KEY (entidade_tipo, entidade_id, calculado_em)
    );

    CREATE TABLE saude_atual (
      entidade_tipo text NOT NULL,
      entidade_id   text NOT NULL,
      score         smallint NOT NULL,
      faixa         text NOT NULL,
      faixa_anterior text,
      tendencia_7d  smallint NOT NULL DEFAULT 0,
      componentes   jsonb NOT NULL,
      -- o que a ação sugerida precisa sem recalcular: tem crítico aberto, atrito alto ativo, motivo principal
      contexto      jsonb NOT NULL DEFAULT '{}',
      versao_regras text NOT NULL,
      calculado_em  timestamptz NOT NULL,
      faixa_mudou_em timestamptz,
      PRIMARY KEY (entidade_tipo, entidade_id)
    );
    CREATE INDEX saude_atual_mudanca_idx ON saude_atual (faixa_mudou_em);

    CREATE TABLE acoes (
      chave                    text PRIMARY KEY,
      tipo                     text NOT NULL,
      chatwoot_conversation_id bigint,
      empresa_id               text,
      usuario_id               text,
      de                       jsonb,
      para                     jsonb,
      baseado_em_score         smallint,
      resultado                text NOT NULL,
      erro                     text,
      executado_em             timestamptz NOT NULL,
      registrado_em            timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX acoes_empresa_idx ON acoes (empresa_id, executado_em DESC);

    CREATE TABLE relatorios_semanais (
      semana     date PRIMARY KEY,
      resumo     text NOT NULL,
      gerado_em  timestamptz NOT NULL DEFAULT now()
    );

    -- ---------- Partições ----------
    CREATE OR REPLACE FUNCTION garantir_particoes_mensais(tabela text, meses_atras int, meses_a_frente int)
    RETURNS int LANGUAGE plpgsql AS $$
    DECLARE
      inicio date := date_trunc('month', now() - make_interval(months => meses_atras))::date;
      fim    date := date_trunc('month', now() + make_interval(months => meses_a_frente))::date;
      mes    date;
      nome   text;
      criadas int := 0;
    BEGIN
      mes := inicio;
      WHILE mes <= fim LOOP
        nome := format('%s_%s', tabela, to_char(mes, 'YYYY_MM'));
        IF to_regclass(nome) IS NULL THEN
          EXECUTE format('CREATE TABLE %I PARTITION OF %I FOR VALUES FROM (%L) TO (%L)',
                         nome, tabela, mes, (mes + interval '1 month')::date);
          criadas := criadas + 1;
        END IF;
        mes := (mes + interval '1 month')::date;
      END LOOP;
      RETURN criadas;
    END $$;

    SELECT garantir_particoes_mensais('mensagens', 3, 3);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP TABLE IF EXISTS relatorios_semanais, acoes, saude_atual, saude_snapshots, config_score, metricas_diarias,
      notas, ajustes_manuais, atritos, sugestoes, tickets, atendimentos, mensagens, lotes_ingestao, motivos, grupos,
      usuarios, empresas CASCADE;
    DROP FUNCTION IF EXISTS garantir_particoes_mensais(text, int, int);
    DROP FUNCTION IF EXISTS novo_id(text);
  `.execute(db);
}
