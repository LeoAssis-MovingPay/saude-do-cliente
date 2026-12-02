import {
  type ConfigSync,
  FILAS,
  type FonteSync,
  type JobCicloSync,
  type JobFonteSync,
  type JobRecalcularMetricas,
  type JobRecalcularSaude,
  type StatusExecucaoSync,
} from '@saude/contracts';
import { type Banco, sync } from '@saude/db';
import type { Efeitos } from '@saude/ingestao';
import type { FlowProducer, Job, Queue } from 'bullmq';
import { sql } from 'kysely';
import { PASSOS } from './fontes';

export interface ContextoSync {
  db: Banco;
  fuso: string;
  cfg: ConfigSync;
  fluxo: FlowProducer;
  filaMetricas: Queue<JobRecalcularMetricas>;
  filaSaude: Queue<JobRecalcularSaude>;
}

/** Status do ciclo a partir das fontes: tudo ok → ok; nada ok → erro; senão parcial. */
export function statusDoCiclo(fontes: StatusExecucaoSync[]): 'ok' | 'parcial' | 'erro' {
  if (fontes.length === 0) return 'erro';
  if (fontes.every((s) => s === 'ok')) return 'ok';
  if (fontes.every((s) => s === 'erro' || s === 'pulado')) return 'erro';
  return 'parcial';
}

/** Onde a próxima leitura começa: o fim da última leitura menos a sobreposição. */
export function inicioDaLeitura(
  cursor: Record<string, unknown> | null,
  sobreposicaoMin: number,
): Date | null {
  const ate = cursor?.ate;
  if (typeof ate !== 'string') return null;
  const t = new Date(ate).getTime();
  return Number.isNaN(t) ? null : new Date(t - sobreposicaoMin * 60_000);
}

const OPCOES_FONTE = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 60_000 },
  // falhou de vez numa fonte: o ciclo segue e fecha como parcial
  ignoreDependencyOnFailure: true,
  removeOnComplete: 200,
  removeOnFail: 500,
};

/** Job "ciclo": abre um ciclo com um job filho por fonte e um job pai "fim" que fecha o ciclo. */
async function abrirCiclo(ctx: ContextoSync, job: Job<Partial<JobCicloSync>>) {
  await sync.fecharTravadas(ctx.db, ctx.cfg.SYNC_TIMEOUT_MIN);
  const base: JobCicloSync = {
    ciclo_id:
      job.data.ciclo_id ?? `cic_${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}_${job.id}`,
    gatilho: job.data.gatilho ?? 'agendado',
    simular: job.data.simular ?? ctx.cfg.SYNC_SIMULAR,
  };
  const fontes = ctx.cfg.SYNC_FONTES;
  await ctx.fluxo.add({
    name: 'fim',
    queueName: FILAS.sync,
    data: base,
    opts: { removeOnComplete: 200, removeOnFail: 500 },
    children: fontes.map((fonte) => ({
      name: 'fonte',
      queueName: FILAS.sync,
      data: { ...base, fonte } satisfies JobFonteSync,
      opts: OPCOES_FONTE,
    })),
  });
  return { ciclo_id: base.ciclo_id, fontes, simular: base.simular };
}

async function aplicarEfeitos(ctx: ContextoSync, e: Efeitos) {
  for (let i = 0; i < e.pares.length; i += 500)
    await ctx.filaMetricas.add(
      'recalcular',
      { pares: e.pares.slice(i, i + 500) },
      {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 1000,
        removeOnFail: 5000,
      },
    );
  if (e.saude.usuarios.length || e.saude.empresas.length)
    await ctx.filaSaude.add('recalcular', { usuarios: e.saude.usuarios, empresas: e.saude.empresas });
}

/**
 * Job "fonte": uma fonte num ciclo. Lock por fonte no Postgres (pg_try_advisory_lock na mesma conexão
 * até o fim): se outra execução da mesma fonte está rodando, registra "pulado" e sai sem erro.
 */
async function rodarFonte(ctx: ContextoSync, job: Job<JobFonteSync>) {
  const { fonte, ciclo_id, gatilho, simular } = job.data;
  const registro = { ciclo_id, fonte, gatilho, simulado: simular };
  return ctx.db.connection().execute(async (conn) => {
    const chave = `sync:${fonte}`;
    const lock = await sql<{ ok: boolean }>`SELECT pg_try_advisory_lock(hashtext(${chave})) AS ok`.execute(
      conn,
    );
    if (!lock.rows[0]?.ok) {
      await sync.registrarPulado(ctx.db, registro, 'outra execução da mesma fonte em andamento');
      return { status: 'pulado' };
    }
    const id = await sync.iniciarExecucao(ctx.db, registro);
    try {
      const cursor = await sync.lerCursor(ctx.db, fonte);
      const r = await PASSOS[fonte as FonteSync]({
        db: ctx.db,
        fuso: ctx.fuso,
        ciclo_id,
        simular,
        desde: inicioDaLeitura(cursor, ctx.cfg.SYNC_SOBREPOSICAO_MIN),
        suporte: ctx.cfg.SUPORTE_TELEFONES,
      });
      if (!simular) {
        await aplicarEfeitos(ctx, r.efeitos);
        if (r.cursor) await sync.gravarCursor(ctx.db, fonte, r.cursor);
      }
      await sync.finalizarExecucao(ctx.db, id, {
        status: 'ok',
        contagens: r.contagens,
        pares_afetados: r.efeitos.pares.length,
      });
      return { status: 'ok', contagens: r.contagens };
    } catch (e) {
      await sync.finalizarExecucao(ctx.db, id, { status: 'erro', erro: (e as Error).message.slice(0, 2000) });
      throw e; // BullMQ tenta de novo (attempts), só esta fonte
    } finally {
      await sql`SELECT pg_advisory_unlock(hashtext(${chave}))`.execute(conn);
    }
  });
}

/** Job "fim": roda depois das fontes (mesmo que alguma tenha falhado) e registra o ciclo como "_ciclo". */
async function fecharCiclo(ctx: ContextoSync, job: Job<JobCicloSync>) {
  const { ciclo_id, gatilho, simular } = job.data;
  const r = await sql<{ fonte: string; status: StatusExecucaoSync }>`
    SELECT DISTINCT ON (fonte) fonte, status FROM sync_execucoes
     WHERE ciclo_id = ${ciclo_id} AND fonte <> '_ciclo'
     ORDER BY fonte, iniciado_em DESC`.execute(ctx.db);
  const porFonte = Object.fromEntries(r.rows.map((l) => [l.fonte, l.status]));
  const status = statusDoCiclo(ctx.cfg.SYNC_FONTES.map((f) => porFonte[f] ?? 'erro'));
  const id = await sync.iniciarExecucao(ctx.db, { ciclo_id, fonte: '_ciclo', gatilho, simulado: simular });
  await sync.finalizarExecucao(ctx.db, id, { status, contagens: { fontes: porFonte } });
  return { ciclo_id, status };
}

export async function processarSync(ctx: ContextoSync, job: Job) {
  if (job.name === 'ciclo') return abrirCiclo(ctx, job);
  if (job.name === 'fonte') return rodarFonte(ctx, job as Job<JobFonteSync>);
  if (job.name === 'fim') return fecharCiclo(ctx, job as Job<JobCicloSync>);
  if (job.name === 'vigia') return { fechadas: await sync.fecharTravadas(ctx.db, ctx.cfg.SYNC_TIMEOUT_MIN) };
  throw new Error(`job de sync desconhecido: ${job.name}`);
}
