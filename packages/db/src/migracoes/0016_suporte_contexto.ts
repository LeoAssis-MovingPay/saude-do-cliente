import { type Kysely, sql } from 'kysely';

/**
 * Modo Suporte, segunda parte:
 * - demandas ganham assunto (junta pedidos iguais), contexto pronto, conversa de origem e a DSMM com o status dela;
 * - conversas_espera: a última foto de cada conversa do WhatsApp, para a tela "Sem resposta";
 * - problemas_massa: o mesmo assunto em muitos clientes no mesmo dia;
 * - avisos: o que o painel conta sozinho (DSMM concluída, problema em massa). conta_id nulo = para o time todo.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE problemas_massa (
      id           text PRIMARY KEY DEFAULT novo_id('mas'),
      assunto      text NOT NULL,
      rotulo       text NOT NULL,
      nivel        text NOT NULL CHECK (nivel IN ('possivel', 'massa')),
      status       text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'resolvido')),
      dsmm_chave   text,
      criado_em    timestamptz NOT NULL DEFAULT now(),
      resolvido_em timestamptz,
      resolvido_por text
    );
    CREATE UNIQUE INDEX problemas_massa_um_aberto ON problemas_massa (assunto) WHERE status = 'aberto';

    ALTER TABLE demandas
      ADD COLUMN assunto text,
      ADD COLUMN assunto_rotulo text,
      ADD COLUMN conversa_ref text,
      ADD COLUMN contexto jsonb,
      ADD COLUMN problema_id text REFERENCES problemas_massa(id) ON DELETE SET NULL,
      ADD COLUMN dsmm_chave text,
      ADD COLUMN dsmm_status text,
      ADD COLUMN dsmm_fase text CHECK (dsmm_fase IN ('dev', 'validacao', 'concluida', 'encerrada'));
    -- quem já tinha uma DSMM no campo do ticket passa a ter no campo dela
    UPDATE demandas SET dsmm_chave = ticket_chave, ticket_chave = NULL WHERE ticket_chave ~ '^(DSMM|DSM)-[0-9]+$';
    CREATE INDEX demandas_assunto ON demandas (assunto, criado_em) WHERE assunto IS NOT NULL;
    CREATE INDEX demandas_conversa ON demandas (conversa_ref) WHERE conversa_ref IS NOT NULL;
    CREATE INDEX demandas_problema ON demandas (problema_id) WHERE problema_id IS NOT NULL;
    CREATE INDEX demandas_dsmm ON demandas (dsmm_chave) WHERE dsmm_chave IS NOT NULL;

    ALTER TABLE demanda_eventos DROP CONSTRAINT demanda_eventos_tipo_check;
    ALTER TABLE demanda_eventos ADD CONSTRAINT demanda_eventos_tipo_check CHECK (tipo IN (
      'criada', 'status', 'dono', 'comentario', 'campo', 'impedimento', 'dsmm', 'massa', 'cliente'));

    CREATE TABLE conversas_espera (
      conversa_ref    text PRIMARY KEY,
      nome            text,
      empresa_id      text REFERENCES empresas(id) ON DELETE SET NULL,
      link            text,
      ultima_msg_ref  text NOT NULL,
      ultima_em       timestamptz NOT NULL,
      esperando_desde timestamptz,
      autor           text,
      trecho          text,
      -- "não precisa de resposta": vale até o cliente escrever de novo
      dispensada_msg  text,
      dispensada_por  text,
      atualizado_em   timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX conversas_espera_fila ON conversas_espera (esperando_desde) WHERE esperando_desde IS NOT NULL;

    CREATE TABLE avisos (
      id          bigserial PRIMARY KEY,
      tipo        text NOT NULL CHECK (tipo IN ('dsmm_concluida', 'dsmm_encerrada', 'dsmm_validacao', 'massa', 'massa_possivel')),
      titulo      text NOT NULL,
      texto       text,
      conta_id    text REFERENCES contas(id) ON DELETE CASCADE,
      demanda_id  text REFERENCES demandas(id) ON DELETE CASCADE,
      problema_id text REFERENCES problemas_massa(id) ON DELETE CASCADE,
      criado_em   timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX avisos_recentes ON avisos (criado_em DESC);
    CREATE TABLE avisos_lidos (
      aviso_id bigint NOT NULL REFERENCES avisos(id) ON DELETE CASCADE,
      conta_id text NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
      lido_em  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (aviso_id, conta_id)
    );

    -- uma linha: quando a rotina do grok-servidor mandou a última foto (mesmo sem conversa nova)
    CREATE TABLE suporte_rotina (
      id          boolean PRIMARY KEY DEFAULT true CHECK (id),
      ultima_foto timestamptz
    );
    INSERT INTO suporte_rotina (id) VALUES (true);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP TABLE suporte_rotina;
    DROP TABLE avisos_lidos;
    DROP TABLE avisos;
    DROP TABLE conversas_espera;
    DELETE FROM demanda_eventos WHERE tipo IN ('dsmm', 'massa', 'cliente');
    ALTER TABLE demanda_eventos DROP CONSTRAINT demanda_eventos_tipo_check;
    ALTER TABLE demanda_eventos ADD CONSTRAINT demanda_eventos_tipo_check CHECK (tipo IN (
      'criada', 'status', 'dono', 'comentario', 'campo', 'impedimento'));
    UPDATE demandas SET ticket_chave = coalesce(ticket_chave, dsmm_chave);
    ALTER TABLE demandas DROP COLUMN assunto, DROP COLUMN assunto_rotulo, DROP COLUMN conversa_ref,
      DROP COLUMN contexto, DROP COLUMN problema_id, DROP COLUMN dsmm_chave, DROP COLUMN dsmm_status,
      DROP COLUMN dsmm_fase;
    DROP TABLE problemas_massa;
  `.execute(db);
}
