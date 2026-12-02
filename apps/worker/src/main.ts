import { FILAS, type JobRecalcularMetricas, type JobRecalcularSaude } from '@saude/contracts';
import { carregarEnvLocal, criarBanco } from '@saude/db';
import { Queue, Worker } from 'bullmq';
import { carregarConfig } from './config';
import { type Contexto, processarManutencao, processarMetricas, processarSaude } from './jobs/processadores';

function conexaoRedis(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    password: u.password || undefined,
    maxRetriesPerRequest: null,
  };
}

async function main() {
  carregarEnvLocal();
  const cfg = carregarConfig();
  const connection = conexaoRedis(cfg.REDIS_URL);
  const db = criarBanco({ url: cfg.DATABASE_URL, maxConexoes: cfg.DB_MAX_CONEXOES, aplicacao: 'worker' });
  const filaSaude = new Queue<JobRecalcularSaude>(FILAS.saude, { connection });
  const filaManutencao = new Queue(FILAS.manutencao, { connection });
  const ctx: Contexto = { db, fuso: cfg.FUSO, filaSaude };

  // Agendamentos (idempotentes: rodar de novo só atualiza).
  await filaSaude.upsertJobScheduler(
    'score-diario',
    { pattern: cfg.SCORE_CRON, tz: cfg.FUSO },
    { name: 'recalcular-todos' },
  );
  await filaManutencao.upsertJobScheduler(
    'particoes',
    { pattern: '0 3 * * *', tz: cfg.FUSO },
    { name: 'particoes' },
  );
  // Primeira subida (banco sem saúde calculada): calcula todo mundo já, sem esperar o horário diário.
  const jaCalculado = await db.selectFrom('saude_atual').select('entidade_id').limit(1).executeTakeFirst();
  if (!jaCalculado)
    // jobId por hora: evita duas cargas se subirem vários workers juntos, sem barrar uma carga nova depois
    await filaSaude.add('recalcular-todos', {} as JobRecalcularSaude, {
      jobId: `carga-inicial-${new Date().toISOString().slice(0, 13)}`,
      removeOnComplete: 100,
    });

  const workers = [
    new Worker<JobRecalcularMetricas>(FILAS.metricas, (job) => processarMetricas(ctx, job), {
      connection,
      concurrency: cfg.CONCORRENCIA_METRICAS,
    }),
    new Worker(FILAS.saude, (job) => processarSaude(ctx, job), {
      connection,
      concurrency: cfg.CONCORRENCIA_SAUDE,
    }),
    new Worker(FILAS.manutencao, () => processarManutencao(ctx), { connection, concurrency: 1 }),
  ];
  for (const w of workers) {
    w.on('completed', (job, r) => console.log(`[${w.name}] ${job.name} ok`, JSON.stringify(r)));
    w.on('failed', (job, err) => console.error(`[${w.name}] ${job?.name} falhou: ${err.message}`));
  }
  console.log('worker iniciado');

  const encerrar = async () => {
    await Promise.allSettled([...workers.map((w) => w.close()), filaSaude.close(), filaManutencao.close()]);
    await db.destroy();
    process.exit(0);
  };
  process.on('SIGTERM', encerrar);
  process.on('SIGINT', encerrar);
}

void main();
