import { type Kysely, sql } from 'kysely';

/**
 * Tela Regras do Suporte:
 * - suporte_regras: uma linha com as regras (jsonb validado por RegrasSuporte) e quem mudou;
 * - suporte_rotina.pedido_em: "Rodar agora", atendido na próxima batida do cron;
 * - suporte_participantes: quem falou em cada grupo, para sugerir colegas; equipe_descartes: quem já disseram que é cliente.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE suporte_regras (
      id             boolean PRIMARY KEY DEFAULT true CHECK (id),
      regras         jsonb NOT NULL DEFAULT '{}',
      atualizado_por text,
      atualizado_em  timestamptz
    );
    INSERT INTO suporte_regras (id) VALUES (true);

    ALTER TABLE suporte_rotina ADD COLUMN pedido_em timestamptz;

    CREATE TABLE suporte_participantes (
      telefone     text NOT NULL,
      conversa_ref text NOT NULL,
      nome         text,
      visto_em     timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (telefone, conversa_ref)
    );
    CREATE TABLE equipe_descartes (
      telefone  text PRIMARY KEY,
      criado_em timestamptz NOT NULL DEFAULT now()
    );
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP TABLE equipe_descartes;
    DROP TABLE suporte_participantes;
    ALTER TABLE suporte_rotina DROP COLUMN pedido_em;
    DROP TABLE suporte_regras;
  `.execute(db);
}
