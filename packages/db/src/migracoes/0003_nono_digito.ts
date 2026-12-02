import { type Kysely, sql } from 'kysely';

/**
 * Celulares brasileiros gravados sem o 9º dígito (+55 DD [6-9]XXXXXXX) passam a ter o 9,
 * como a normalização de telefone faz agora na entrada. Usuário só é corrigido se o número
 * com 9 ainda não pertence a outro usuário. Mensagens desses números que estavam "sem vínculo"
 * são ligadas ao usuário. As métricas desses dias são refeitas pelo comando
 * `node dist/reprocessar-metricas.js` do worker (docker compose run --rm worker node dist/reprocessar-metricas.js 120).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    UPDATE usuarios u
       SET telefone = substr(u.telefone, 1, 5) || '9' || substr(u.telefone, 6)
     WHERE u.telefone ~ '^\\+55[1-9][0-9][6-9][0-9]{7}$'
       AND NOT EXISTS (
         SELECT 1 FROM usuarios o WHERE o.telefone = substr(u.telefone, 1, 5) || '9' || substr(u.telefone, 6)
       );

    UPDATE mensagens
       SET telefone = substr(telefone, 1, 5) || '9' || substr(telefone, 6)
     WHERE telefone ~ '^\\+55[1-9][0-9][6-9][0-9]{7}$';

    UPDATE mensagens m
       SET usuario_id = u.id, empresa_id = u.empresa_id
      FROM usuarios u
     WHERE m.telefone = u.telefone AND m.usuario_id IS NULL AND m.lado = 'cliente';
  `.execute(db);
}

export async function down(): Promise<void> {
  // irreversível de propósito: não há como saber quais números vieram sem o 9
}
