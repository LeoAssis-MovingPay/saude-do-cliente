import { type Kysely, sql } from 'kysely';

/**
 * Uso do sistema (transações e URs por mês), registradora por dia e a página Regras.
 * - uso_config: quem dá o peso da prioridade (tpv ou uso), pesos e níveis. Começa em tpv: nada muda até alguém trocar.
 * - registradora_dias: parcelas que precisam de UR, parcelas com UR, URs enviadas e aceitas por dia de cada empresa.
 * - config_score.criada_por: quem salvou cada versão das regras do score.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE uso_mensal (
      empresa_id    text NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
      mes           date NOT NULL CHECK (extract(day FROM mes) = 1),
      transacoes    integer CHECK (transacoes >= 0),
      urs           integer CHECK (urs >= 0),
      fonte         text NOT NULL DEFAULT 'grok',
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, mes)
    );
    CREATE INDEX uso_mensal_mes_idx ON uso_mensal (mes);

    CREATE TABLE uso_config (
      id             boolean PRIMARY KEY DEFAULT true CHECK (id),
      regras         jsonb NOT NULL DEFAULT '{}',
      atualizado_por text,
      atualizado_em  timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO uso_config DEFAULT VALUES;

    CREATE TABLE uso_excecoes (
      empresa_id text PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
      letra      text NOT NULL CHECK (letra ~ '^[A-E]$'),
      motivo     text NOT NULL,
      valido_ate date,
      criado_por text NOT NULL,
      criado_em  timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE registradora_situacao (
      empresa_id   text NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
      registradora text NOT NULL,
      credencial   text NOT NULL DEFAULT 'ok' CHECK (credencial IN ('ok', 'recusada', 'sem_token')),
      ultima_ur    timestamptz,
      motivos      jsonb NOT NULL DEFAULT '[]',
      lido_em      timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, registradora)
    );

    CREATE TABLE registradora_dias (
      empresa_id      text NOT NULL,
      registradora    text NOT NULL,
      dia             date NOT NULL,
      parcelas        integer CHECK (parcelas >= 0),
      parcelas_com_ur integer CHECK (parcelas_com_ur >= 0),
      urs             integer NOT NULL CHECK (urs >= 0),
      aceitas         integer NOT NULL CHECK (aceitas >= 0),
      PRIMARY KEY (empresa_id, registradora, dia),
      FOREIGN KEY (empresa_id, registradora) REFERENCES registradora_situacao ON DELETE CASCADE
    );

    ALTER TABLE config_score ADD COLUMN criada_por text;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE config_score DROP COLUMN criada_por;
    DROP TABLE registradora_dias, registradora_situacao, uso_excecoes, uso_config, uso_mensal;
  `.execute(db);
}
