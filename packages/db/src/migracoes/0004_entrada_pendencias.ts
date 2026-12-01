import { type Kysely, sql } from 'kysely';

/**
 * Entrada de clientes:
 * - `pendencias_cadastro`: tudo que chegou e não pôde entrar sozinho (empresa não encontrada,
 *   telefone inválido, sem nome, telefone em outra empresa, duplicados). Uma por (ref, motivo):
 *   reenviar o mesmo registro não duplica, só atualiza o detalhe e soma `ocorrencias`.
 * - `usuarios.interno`: pessoas da MovingPay (testes, homologação). Não pesam na saúde da empresa.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE usuarios ADD COLUMN interno boolean NOT NULL DEFAULT false;

    CREATE TABLE pendencias_cadastro (
      id            text PRIMARY KEY DEFAULT novo_id('pen'),
      tipo          text NOT NULL CHECK (tipo IN ('empresa', 'grupo', 'usuario')),
      ref           text NOT NULL,
      motivo        text NOT NULL,
      origem        text NOT NULL,
      status        text NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'resolvida', 'ignorada')),
      -- registro como chegou + contexto do problema (empresa atual, pista, usuários envolvidos)
      detalhe       jsonb NOT NULL DEFAULT '{}'::jsonb,
      usuario_id    text REFERENCES usuarios(id) ON DELETE SET NULL,
      grupo_jid     text REFERENCES grupos(jid) ON DELETE SET NULL,
      ocorrencias   int NOT NULL DEFAULT 1,
      resolucao     text,
      resolvida_por text,
      resolvida_em  timestamptz,
      criado_em     timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      UNIQUE (ref, motivo)
    );
    CREATE INDEX pendencias_abertas_idx ON pendencias_cadastro (motivo, atualizado_em DESC) WHERE status = 'aberta';
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP TABLE IF EXISTS pendencias_cadastro;
    ALTER TABLE usuarios DROP COLUMN IF EXISTS interno;
  `.execute(db);
}
