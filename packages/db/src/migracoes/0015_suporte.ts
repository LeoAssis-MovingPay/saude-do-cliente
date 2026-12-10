import { type Kysely, sql } from 'kysely';

/**
 * Modo Suporte: o trabalho do dia a dia do time.
 * - demandas: tudo que alguém precisa fazer (veio do Slack, do WhatsApp, do Jira ou foi criado na mão).
 *   Nasce em 'triagem' quando vem de fora (Grok/Slack) e só vira trabalho depois que uma pessoa aceita.
 * - demanda_eventos: linha do tempo da demanda (criação, mudança de status/dono, comentários, bloqueios).
 * - impedimentos: problemas da própria MovingPay que travam o suporte (sem acesso ao banco, ferramenta fora...).
 *   Uma demanda ligada a um impedimento aberto aparece como "Bloqueada (interno)" na fila.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE demandas (
      id            text PRIMARY KEY DEFAULT novo_id('dem'),
      titulo        text NOT NULL,
      descricao     text,
      origem        text NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'slack', 'whatsapp', 'jira')),
      origem_ref    text,
      origem_link   text,
      status        text NOT NULL DEFAULT 'triagem' CHECK (status IN (
                      'triagem', 'sem_dono', 'em_andamento', 'aguardando_cliente', 'aguardando_dev',
                      'concluida', 'descartada')),
      prioridade    text NOT NULL DEFAULT 'media' CHECK (prioridade IN ('critica', 'alta', 'media', 'baixa')),
      empresa_id    text REFERENCES empresas(id) ON DELETE SET NULL,
      solicitante   text,
      dono_id       text REFERENCES contas(id) ON DELETE SET NULL,
      ticket_chave  text,
      prazo_em      timestamptz,
      criado_por    text,
      criado_em     timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      status_desde  timestamptz NOT NULL DEFAULT now(),
      concluida_em  timestamptz,
      UNIQUE (origem, origem_ref)
    );
    CREATE INDEX demandas_status ON demandas (status, criado_em);
    CREATE INDEX demandas_dono ON demandas (dono_id) WHERE status NOT IN ('concluida', 'descartada');
    CREATE INDEX demandas_empresa ON demandas (empresa_id) WHERE empresa_id IS NOT NULL;

    CREATE TABLE demanda_eventos (
      id         bigserial PRIMARY KEY,
      demanda_id text NOT NULL REFERENCES demandas(id) ON DELETE CASCADE,
      tipo       text NOT NULL CHECK (tipo IN ('criada', 'status', 'dono', 'comentario', 'campo', 'impedimento')),
      texto      text NOT NULL,
      autor      text,
      criado_em  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX demanda_eventos_demanda ON demanda_eventos (demanda_id, id);

    CREATE TABLE impedimentos (
      id            text PRIMARY KEY DEFAULT novo_id('imp'),
      titulo        text NOT NULL,
      descricao     text,
      tipo          text NOT NULL DEFAULT 'acesso' CHECK (tipo IN (
                      'acesso', 'infraestrutura', 'ferramenta', 'dependencia', 'processo', 'outro')),
      recurso       text,
      alcance       text NOT NULL DEFAULT 'time' CHECK (alcance IN ('pessoa', 'time')),
      responsavel   text,
      status        text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'escalado', 'resolvido')),
      reportado_por text,
      origem        text NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'slack')),
      origem_ref    text,
      origem_link   text,
      resolucao     text,
      criado_em     timestamptz NOT NULL DEFAULT now(),
      escalado_em   timestamptz,
      resolvido_em  timestamptz,
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      UNIQUE (origem, origem_ref)
    );
    CREATE INDEX impedimentos_status ON impedimentos (status, criado_em DESC);

    CREATE TABLE demanda_impedimentos (
      demanda_id     text NOT NULL REFERENCES demandas(id) ON DELETE CASCADE,
      impedimento_id text NOT NULL REFERENCES impedimentos(id) ON DELETE CASCADE,
      criado_em      timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (demanda_id, impedimento_id)
    );
    CREATE INDEX demanda_impedimentos_imp ON demanda_impedimentos (impedimento_id);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP TABLE demanda_impedimentos;
    DROP TABLE impedimentos;
    DROP TABLE demanda_eventos;
    DROP TABLE demandas;
  `.execute(db);
}
