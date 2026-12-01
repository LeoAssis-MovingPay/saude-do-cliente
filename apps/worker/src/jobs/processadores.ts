import type { JobRecalcularMetricas, JobRecalcularSaude } from '@saude/contracts';
import { type Banco, SEM_VINCULO, metricas } from '@saude/db';
import type { Job, Queue } from 'bullmq';
import { sql } from 'kysely';
import { configAtiva, recalcularSaude, recalcularTodos } from './recalcular-saude';

export interface Contexto {
  db: Banco;
  fuso: string;
  filaSaude: Queue<JobRecalcularSaude>;
}

/** metricas.recalcular → atualiza metricas_diarias e pede recálculo de saúde dos afetados. */
export async function processarMetricas(ctx: Contexto, job: Job<JobRecalcularMetricas>) {
  const { pares } = job.data;
  const n = await metricas.recalcularMetricasDiarias(ctx.db, pares, ctx.fuso);
  const usuarios = [...new Set(pares.map((p) => p.usuario_id).filter((u) => u !== SEM_VINCULO))];
  const empresas = [...new Set(pares.map((p) => p.empresa_id))];
  await ctx.filaSaude.add(
    'recalcular',
    { usuarios, empresas },
    {
      removeOnComplete: 1000,
      removeOnFail: 5000,
      attempts: 5,
      backoff: { type: 'exponential', delay: 2000 },
    },
  );
  return { linhas: n };
}

/** saude.recalcular (afetados) ou saude.recalcular-todos (diário). */
export async function processarSaude(ctx: Contexto, job: Job<JobRecalcularSaude | Record<string, never>>) {
  const agora = new Date();
  if (job.name === 'recalcular-todos') return { entidades: await recalcularTodos(ctx.db, agora, ctx.fuso) };
  const { usuarios = [], empresas = [] } = job.data as JobRecalcularSaude;
  const config = await configAtiva(ctx.db);
  const a = await recalcularSaude(ctx.db, 'usuario', usuarios, agora, config, ctx.fuso);
  const b = await recalcularSaude(ctx.db, 'empresa', empresas, agora, config, ctx.fuso);
  return { entidades: a + b };
}

/** manutencao.particoes → garante partições de mensagens 3 meses à frente. */
export async function processarManutencao(ctx: Contexto) {
  const r = await sql<{
    criadas: number;
  }>`SELECT garantir_particoes_mensais('mensagens', 0, 3) AS criadas`.execute(ctx.db);
  return { particoes_criadas: r.rows[0]?.criadas ?? 0 };
}
