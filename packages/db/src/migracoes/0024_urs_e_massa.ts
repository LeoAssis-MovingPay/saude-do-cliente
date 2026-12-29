import { type Kysely, sql } from 'kysely';

/**
 * - registradora_detalhes: URs por dia, motivo e bandeira. Os motivos saíam só dos últimos 8 dias e não batiam com as
 *   URs dos 21 dias; daqui os dois saem da mesma janela. motivo = 'aceita' ou o código do que parou.
 * - registradora_situacao.lojas: quantas lojas cada motivo atinge (só contagem) e .referencias: o id do cliente lá.
 * - problemas_massa: dono, arquivado (fica vigiando se volta) e descartado (o assunto não conta mais).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE registradora_detalhes (
      empresa_id   text NOT NULL,
      registradora text NOT NULL,
      dia          date NOT NULL,
      motivo       text NOT NULL,
      bandeira     text NOT NULL,
      urs          integer NOT NULL CHECK (urs >= 0),
      PRIMARY KEY (empresa_id, registradora, dia, motivo, bandeira),
      FOREIGN KEY (empresa_id, registradora) REFERENCES registradora_situacao ON DELETE CASCADE
    );
    ALTER TABLE registradora_situacao
      ADD COLUMN lojas jsonb NOT NULL DEFAULT '[]',
      ADD COLUMN referencias jsonb NOT NULL DEFAULT '[]';

    ALTER TABLE problemas_massa DROP CONSTRAINT problemas_massa_status_check;
    UPDATE problemas_massa SET status = 'arquivado' WHERE status = 'resolvido';
    ALTER TABLE problemas_massa
      ADD CONSTRAINT problemas_massa_status_check CHECK (status IN ('aberto', 'arquivado', 'descartado')),
      ADD COLUMN dono_id text REFERENCES contas(id) ON DELETE SET NULL,
      ADD COLUMN observacao text,
      ADD COLUMN voltas integer NOT NULL DEFAULT 0,
      ADD COLUMN voltou_em timestamptz;
    CREATE INDEX problemas_massa_assunto ON problemas_massa (assunto);

    ALTER TABLE avisos DROP CONSTRAINT avisos_tipo_check;
    ALTER TABLE avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
      'dsmm_concluida', 'dsmm_encerrada', 'dsmm_validacao', 'massa', 'massa_possivel', 'massa_voltou'));
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DELETE FROM avisos WHERE tipo = 'massa_voltou';
    ALTER TABLE avisos DROP CONSTRAINT avisos_tipo_check;
    ALTER TABLE avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
      'dsmm_concluida', 'dsmm_encerrada', 'dsmm_validacao', 'massa', 'massa_possivel'));
    DROP INDEX problemas_massa_assunto;
    ALTER TABLE problemas_massa DROP CONSTRAINT problemas_massa_status_check;
    UPDATE problemas_massa SET status = 'resolvido' WHERE status <> 'aberto';
    ALTER TABLE problemas_massa
      ADD CONSTRAINT problemas_massa_status_check CHECK (status IN ('aberto', 'resolvido')),
      DROP COLUMN dono_id, DROP COLUMN observacao, DROP COLUMN voltas, DROP COLUMN voltou_em;
    ALTER TABLE registradora_situacao DROP COLUMN lojas, DROP COLUMN referencias;
    DROP TABLE registradora_detalhes;
  `.execute(db);
}
