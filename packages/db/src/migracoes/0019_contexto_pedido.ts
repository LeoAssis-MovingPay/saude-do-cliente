import { type Kysely, sql } from 'kysely';

/**
 * Pedido de contexto: demanda que nasceu só com uma mensagem (botão "Virar demanda") ou em que alguém clicou em
 * "Atualizar contexto". A rotina do grok-servidor lê a conversa inteira e devolve o resumo.
 * As demandas abertas do WhatsApp que ficaram sem resumo já entram na fila.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE demandas ADD COLUMN contexto_pedido_em timestamptz;
    CREATE INDEX demandas_contexto_pedido ON demandas (contexto_pedido_em) WHERE contexto_pedido_em IS NOT NULL;
    UPDATE demandas SET contexto_pedido_em = now()
    WHERE conversa_ref IS NOT NULL AND contexto->>'resumo' IS NULL AND status NOT IN ('concluida', 'descartada');
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE demandas DROP COLUMN contexto_pedido_em`.execute(db);
}
