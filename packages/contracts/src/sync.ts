import { z } from 'zod';

/**
 * Sync agendado: o painel lê Chatwoot e Jira sozinho, sem LLM. Tudo com padrão seguro: desligado e,
 * quando ligado, em simulação até alguém trocar SYNC_SIMULAR.
 */
const booleano = (padrao: boolean) =>
  z.preprocess(
    (v) =>
      v === undefined || v === '' ? padrao : ['1', 'true', 'sim', 'yes'].includes(String(v).toLowerCase()),
    z.boolean(),
  );
const numero = (padrao: number) =>
  z.preprocess((v) => (v === undefined || v === '' ? padrao : v), z.coerce.number().int().min(1));
const texto = (padrao: string) => z.preprocess((v) => (v === undefined || v === '' ? padrao : v), z.string());

export const FONTES_SYNC = ['chatwoot', 'jira'] as const;
export type FonteSync = (typeof FONTES_SYNC)[number];

export const ConfigSync = z.object({
  SYNC_ATIVO: booleano(false),
  SYNC_SIMULAR: booleano(true),
  SYNC_FONTES: texto('chatwoot,jira').transform((s) =>
    s
      .split(',')
      .map((f) => f.trim())
      .filter((f): f is FonteSync => (FONTES_SYNC as readonly string[]).includes(f)),
  ),
  SYNC_CRON: texto('0 14,18 * * *'),
  /** Volta este tanto antes do cursor a cada rodada (mensagem que chegou atrasada no Chatwoot). */
  SYNC_SOBREPOSICAO_MIN: numero(30),
  /** Execução "rodando" há mais que isso é dada como travada e fecha como erro. */
  SYNC_TIMEOUT_MIN: numero(25),
  /** Telefones do suporte (separados por vírgula): mensagens deles são lado "suporte". */
  SUPORTE_TELEFONES: texto('+5514997341697').transform((s) =>
    s
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
  ),
});
export type ConfigSync = z.infer<typeof ConfigSync>;

export type GatilhoSync = 'agendado' | 'manual' | 'backfill';
export type StatusExecucaoSync = 'rodando' | 'ok' | 'parcial' | 'erro' | 'pulado';

export interface JobCicloSync {
  ciclo_id: string;
  gatilho: GatilhoSync;
  simular: boolean;
}

export interface JobFonteSync extends JobCicloSync {
  fonte: FonteSync;
}
