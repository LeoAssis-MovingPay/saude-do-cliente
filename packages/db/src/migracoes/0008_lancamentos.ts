import { type Kysely, sql } from 'kysely';

/**
 * Lançamento manual e sugestões editáveis:
 * - atrito ganha a gravidade 'altissima' (tira 20 pontos e some em 180 dias) e o motivo (opcional);
 * - elogios: elogio ou feedback do cliente, ligado ao usuário que fez e à empresa dele.
 *   Elogio devolve pontos por um tempo; feedback fica só registrado;
 * - atendimentos.canal: interação lançada à mão (ligação, e-mail, reunião, WhatsApp fora do bot)
 *   entra como atendimento e conta nas métricas como os do WhatsApp.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE atritos DROP CONSTRAINT IF EXISTS atritos_gravidade_check;
    ALTER TABLE atritos ADD CONSTRAINT atritos_gravidade_check
      CHECK (gravidade IN ('baixa', 'media', 'alta', 'altissima'));
    ALTER TABLE atritos ADD COLUMN motivo text REFERENCES motivos(codigo);

    CREATE TABLE elogios (
      id          text PRIMARY KEY DEFAULT novo_id('elo'),
      empresa_id  text NOT NULL REFERENCES empresas(id),
      usuario_id  text REFERENCES usuarios(id),
      tipo        text NOT NULL CHECK (tipo IN ('elogio', 'feedback')),
      canal       text,
      texto       text NOT NULL,
      ocorrido_em timestamptz NOT NULL,
      origem      text NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'grok')),
      criado_por  text NOT NULL,
      criado_em   timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX elogios_empresa_idx ON elogios (empresa_id, ocorrido_em DESC);
    CREATE INDEX elogios_usuario_idx ON elogios (usuario_id, ocorrido_em DESC);

    ALTER TABLE atendimentos ADD COLUMN canal text NOT NULL DEFAULT 'whatsapp'
      CHECK (canal IN ('whatsapp', 'ligacao', 'email', 'reuniao', 'whatsapp_fora'));
    ALTER TABLE atendimentos ADD COLUMN criado_por text;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DELETE FROM atendimentos WHERE canal <> 'whatsapp';
    ALTER TABLE atendimentos DROP COLUMN criado_por, DROP COLUMN canal;
    DROP TABLE elogios;
    ALTER TABLE atritos DROP COLUMN motivo;
    UPDATE atritos SET gravidade = 'alta' WHERE gravidade = 'altissima';
    ALTER TABLE atritos DROP CONSTRAINT atritos_gravidade_check;
    ALTER TABLE atritos ADD CONSTRAINT atritos_gravidade_check CHECK (gravidade IN ('baixa', 'media', 'alta'));
  `.execute(db);
}
