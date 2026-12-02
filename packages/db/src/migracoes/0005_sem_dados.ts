import { type Kysely, sql } from 'kysely';

/**
 * "Sem dados": empresa ou usuário sem nenhuma mensagem, ticket, atrito ou ajuste deixa de aparecer
 * com 100 (Saudável) e passa a ter score null e faixa 'sem_dados'.
 *
 * Os 100 já gravados sem nenhum componente vieram justamente da falta de dados: saem da saúde atual
 * e do histórico, e o worker recalcula todo mundo ao subir (saude_atual vazia = carga inicial).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE saude_atual ALTER COLUMN score DROP NOT NULL;
    DELETE FROM saude_snapshots WHERE score = 100 AND componentes = '[]'::jsonb;
    DELETE FROM saude_atual;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DELETE FROM saude_atual WHERE score IS NULL;
    ALTER TABLE saude_atual ALTER COLUMN score SET NOT NULL;
  `.execute(db);
}
