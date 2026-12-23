import { FILAS, type JobRecalcularMetricas, type JobRecalcularSaude } from '@saude/contracts';
import { sync } from '@saude/db';
import { carregarEnvLocal, criarBanco } from '@saude/db';
import { ClienteJira } from '@saude/ingestao';
import { FlowProducer, Queue, Worker } from 'bullmq';
import { carregarConfig } from './config';
import { type Contexto, processarManutencao, processarMetricas, processarSaude } from './jobs/processadores';
import { processarDsmm } from './jobs/suporte';
import { type ContextoSync, processarSync } from './sync/ciclo';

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
  const filaMetricas = new Queue<JobRecalcularMetricas>(FILAS.metricas, { connection });
  const filaSync = new Queue(FILAS.sync, { connection });
  const fluxo = new FlowProducer({ connection });
  const ctxSync: ContextoSync = { db, fuso: cfg.FUSO, cfg, fluxo, filaMetricas, filaSaude };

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
  // Sync agendado (Chatwoot/Jira direto, sem LLM): só liga com SYNC_ATIVO=true; desligado, remove o agendamento.
  if (cfg.SYNC_ATIVO) {
    await filaSync.upsertJobScheduler(
      'sync-ciclo',
      { pattern: cfg.SYNC_CRON, tz: cfg.FUSO },
      { name: 'ciclo', data: { gatilho: 'agendado' } },
    );
  } else {
    await filaSync.removeJobScheduler('sync-ciclo');
  }
  // vigia de execuções travadas: barato, roda sempre
  await filaSync.upsertJobScheduler(
    'sync-vigia',
    { pattern: '*/10 * * * *', tz: cfg.FUSO },
    { name: 'vigia' },
  );
  // Modo Suporte: status das DSMMs que alguma demanda espera. Sem token do Jira, só chega pelo lote do Grok.
  const jira = new ClienteJira(cfg);
  const filaSuporte = new Queue(FILAS.suporte, { connection });
  if (jira.configurado)
    await filaSuporte.upsertJobScheduler(
      'dsmm-status',
      { pattern: cfg.DSMM_CRON, tz: cfg.FUSO },
      { name: 'dsmm', opts: { removeOnComplete: 100, removeOnFail: 500 } },
    );
  else await filaSuporte.removeJobScheduler('dsmm-status');
  await sync.garantirEquipeInterna(db, cfg.SUPORTE_TELEFONES);
  console.log(
    `sync: ${cfg.SYNC_ATIVO ? `ativo (${cfg.SYNC_CRON}, ${cfg.SYNC_SIMULAR ? 'simulação' : 'gravando'})` : 'desligado'}; fontes ${cfg.SYNC_FONTES.join(', ')}`,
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
    new Worker(FILAS.suporte, () => processarDsmm(db, jira), { connection, concurrency: 1 }),
    // uma coisa por vez: as fontes do ciclo rodam em sequência
    new Worker(FILAS.sync, (job) => processarSync(ctxSync, job), { connection, concurrency: 1 }),
  ];
  for (const w of workers) {
    w.on('completed', (job, r) => console.log(`[${w.name}] ${job.name} ok`, JSON.stringify(r)));
    w.on('failed', (job, err) => console.error(`[${w.name}] ${job?.name} falhou: ${err.message}`));
  }
  console.log('worker iniciado');

  const encerrar = async () => {
    await Promise.allSettled([
      ...workers.map((w) => w.close()),
      filaSaude.close(),
      filaManutencao.close(),
      filaMetricas.close(),
      filaSync.close(),
      filaSuporte.close(),
      fluxo.close(),
    ]);
    await db.destroy();
    process.exit(0);
  };
  process.on('SIGTERM', encerrar);
  process.on('SIGINT', encerrar);
}

void main();
