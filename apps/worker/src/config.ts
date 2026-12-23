import { ConfigJira, ConfigSync } from '@saude/contracts';
import { z } from 'zod';

const Env = ConfigSync.merge(ConfigJira).extend({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  FUSO: z.string().default('America/Sao_Paulo'),
  /** Recalculo completo diário (atritos perdem peso com o tempo mesmo sem evento novo). */
  SCORE_CRON: z.string().default('0 8 * * *'),
  CONCORRENCIA_METRICAS: z.coerce.number().int().min(1).default(4),
  CONCORRENCIA_SAUDE: z.coerce.number().int().min(1).default(2),
  /** De quanto em quanto tempo olhar no Jira as DSMMs que alguma demanda espera. */
  DSMM_CRON: z.preprocess((v) => v || undefined, z.string().default('*/5 * * * *')),
  DB_MAX_CONEXOES: z.coerce.number().int().default(10),
});
export type ConfigWorker = z.infer<typeof Env>;

export function carregarConfig(env = process.env): ConfigWorker {
  const r = Env.safeParse(env);
  if (!r.success)
    throw new Error(`Configuração inválida: ${r.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  return r.data;
}
