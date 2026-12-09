import { FILAS, type JobRecalcularMetricas } from '@saude/contracts';
import { criarBanco, metricas } from '@saude/db';
import { Queue } from 'bullmq';
import { carregarConfig } from './config';

/**
 * Enfileira o recálculo das métricas diárias dos últimos N dias (padrão 120), para todas as empresas e
 * usuários com mensagens ou tickets, e para as linhas que já existem (zera as que ficaram órfãs). Cada
 * bloco recalculado pede em seguida a saúde dos afetados. O mesmo que o botão "Recalcular saúde" da tela
 * Logs faz com "refazer as métricas" marcado.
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
  const pares = await metricas.paresParaReprocessar(db, dias, cfg.FUSO);
  for (let i = 0; i < pares.length; i += 500)
    await fila.add('recalcular', { pares: pares.slice(i, i + 500) });
  console.log(`${pares.length} pares (empresa, usuário, dia) enfileirados para recálculo`);
  await fila.close();
  await db.destroy();
}

void main();
