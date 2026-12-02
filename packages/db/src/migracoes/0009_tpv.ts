import { type Kysely, sql } from 'kysely';

/**
 * TPV (quanto o cliente movimenta no console) e prioridade.
 * - tpv_mensal: TPV por empresa e mês, em centavos (o Grok envia lido do ebdb; depois, o sync).
 * - tpv_niveis: níveis A–E com o TPV mínimo e o peso da prioridade (editáveis na tela Níveis de TPV).
 * - tpv_config: uma linha só, com a janela, o alerta de queda e os limites P1–P4.
 * - tpv_excecoes: empresa com nível fixo, com motivo e validade.
 * O TPV não entra no score de saúde: só no peso da prioridade.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE tpv_mensal (
      empresa_id    text NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
      mes           date NOT NULL CHECK (extract(day FROM mes) = 1),
      valor_centavos bigint NOT NULL CHECK (valor_centavos >= 0),
      transacoes    integer,
      fonte         text NOT NULL DEFAULT 'grok',
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, mes)
    );
    CREATE INDEX tpv_mensal_mes_idx ON tpv_mensal (mes);

    CREATE TABLE tpv_niveis (
      letra           text PRIMARY KEY CHECK (letra ~ '^[A-Z]$'),
      nome            text NOT NULL,
      minimo_centavos bigint NOT NULL CHECK (minimo_centavos >= 0),
      peso            numeric(4, 2) NOT NULL CHECK (peso > 0 AND peso <= 5)
    );
    INSERT INTO tpv_niveis (letra, nome, minimo_centavos, peso) VALUES
      ('A', 'Estratégico', 1000000000, 1.5),
      ('B', 'Grande',       300000000, 1.25),
      ('C', 'Médio',        100000000, 1),
      ('D', 'Pequeno',       20000000, 0.8),
      ('E', 'Inicial',              0, 0.6);

    CREATE TABLE tpv_config (
      id               boolean PRIMARY KEY DEFAULT true CHECK (id),
      janela           text NOT NULL DEFAULT 'mes_fechado' CHECK (janela IN ('mes_fechado', 'media_3m')),
      alerta_queda_pct smallint NOT NULL DEFAULT 30 CHECK (alerta_queda_pct BETWEEN 1 AND 100),
      limites          jsonb NOT NULL DEFAULT '{"p1":70,"p2":50,"p3":30,"p4":15}',
      atualizado_por   text,
      atualizado_em    timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO tpv_config DEFAULT VALUES;

    CREATE TABLE tpv_excecoes (
      empresa_id text PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
      letra      text NOT NULL REFERENCES tpv_niveis(letra) ON UPDATE CASCADE,
      motivo     text NOT NULL,
      valido_ate date,
      criado_por text NOT NULL,
      criado_em  timestamptz NOT NULL DEFAULT now()
    );
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE tpv_excecoes, tpv_config, tpv_niveis, tpv_mensal;`.execute(db);
}
