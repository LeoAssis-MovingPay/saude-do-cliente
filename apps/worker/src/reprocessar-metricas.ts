import { FILAS, type JobRecalcularMetricas } from '@saude/contracts';
import { SEM_VINCULO, criarBanco } from '@saude/db';
import { Queue } from 'bullmq';
import { sql } from 'kysely';
import { carregarConfig } from './config';

/**
 * Enfileira o recálculo das métricas diárias dos últimos N dias (padrão 120), para todas as
 * empresas e usuários com mensagens ou tickets, e para as linhas que já existem (zera as que ficaram órfãs). Use depois de correções em massa (vínculos,
 * migrações de telefone, mudança de regra de métrica). O worker processa em seguida.
 *   node dist/reprocessar-metricas.js [dias]
 *   docker compose run --rm worker node dist/reprocessar-metricas.js 120
 */
async function main() {
  const dias = Number(process.argv[2] ?? 120);
  const cfg = carregarConfig();
  const db = criarBanco({ url: cfg.DATABASE_URL, maxConexoes: 2, aplicacao: 'reprocessar' });
  const u = new URL(cfg.REDIS_URL);
  const fila = new Queue<JobRecalcularMetricas>(FILAS.metricas, {
    connection: { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined },
  });
  // estatísticas em dia: depois de cargas grandes o planejador sem ANALYZE escolhe planos muito lentos
  await sql`ANALYZE mensagens, atendimentos, tickets, metricas_diarias`.execute(db);
  const r = await sql<{ empresa_id: string; usuario_id: string; dia: string }>`
    SELECT DISTINCT empresa_id, coalesce(usuario_id, ${SEM_VINCULO}) AS usuario_id,
           (enviada_em AT TIME ZONE ${cfg.FUSO})::date::text AS dia
      FROM mensagens
     WHERE lado = 'cliente' AND empresa_id IS NOT NULL AND enviada_em >= now() - make_interval(days => ${dias})
    UNION
    SELECT DISTINCT empresa_id, coalesce(usuario_id, ${SEM_VINCULO}), (criado_em AT TIME ZONE ${cfg.FUSO})::date::text
      FROM tickets
     WHERE empresa_id IS NOT NULL AND area = 'suporte' AND criado_em >= now() - make_interval(days => ${dias})
    UNION
    -- linhas que já existem: se as mensagens mudaram de usuário/empresa (migração, cadastro), a linha antiga
    -- (ex.: empresa + _sem_vinculo) não sai das consultas acima e ficaria com a contagem velha, em dobro
    SELECT empresa_id, usuario_id, dia::text
      FROM metricas_diarias
     WHERE dia >= (now() - make_interval(days => ${dias}))::date`.execute(db);
  for (let i = 0; i < r.rows.length; i += 500)
    await fila.add('recalcular', { pares: r.rows.slice(i, i + 500) });
  console.log(`${r.rows.length} pares (empresa, usuário, dia) enfileirados para recálculo`);
  await fila.close();
  await db.destroy();
}

void main();
