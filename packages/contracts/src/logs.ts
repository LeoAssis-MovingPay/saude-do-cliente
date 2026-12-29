import { z } from 'zod';

export const NivelLog = z.enum(['info', 'aviso', 'erro']);
export type NivelLog = z.infer<typeof NivelLog>;

/** Uma linha de log. origem: quem gerou (grok, whatsapp, jira, tpv, servidor...). */
export const NovoLog = z.object({
  nivel: NivelLog.default('info'),
  origem: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-zA-Z0-9_.:-]+$/, 'use só letras, números, _ . : -'),
  mensagem: z.string().trim().min(1).max(2000),
  /** qualquer JSON com contexto (contagens, ids, erro técnico). Sem senhas nem tokens. */
  detalhes: z.unknown().optional(),
  ocorrido_em: z.string().datetime({ offset: true }).optional(),
});
export type NovoLog = z.infer<typeof NovoLog>;

/** Aceita uma linha ({nivel, origem, mensagem...}) ou várias ({itens: [...]}, até 500). */
export const EntradaLogs = z.preprocess(
  (v) => (v && typeof v === 'object' && !Array.isArray(v) && !('itens' in v) ? { itens: [v] } : v),
  z.object({ itens: z.array(NovoLog).min(1).max(500) }),
);
export type EntradaLogs = z.infer<typeof EntradaLogs>;

/** Cada modo do painel tem a sua tela de logs. */
export const PainelLogs = z.enum(['saude', 'suporte']);
export type PainelLogs = z.infer<typeof PainelLogs>;

/**
 * Origens das rotinas do modo Suporte ("grok.demandas" vale também para "grok.demandas.x").
 * Todo o resto aparece nos logs da Saúde.
 */
export const ORIGENS_SUPORTE = ['grok.demandas', 'grok.encerrar', 'grok.suporte', 'suporte'] as const;
export function painelDaOrigem(origem: string): PainelLogs {
  const o = origem.trim().toLowerCase();
  return ORIGENS_SUPORTE.some((p) => o === p || o.startsWith(`${p}.`)) ? 'suporte' : 'saude';
}

export const ResumoLogsQuery = z.object({ painel: PainelLogs.optional() });
export type ResumoLogsQuery = z.infer<typeof ResumoLogsQuery>;

export const LogsQuery = z.object({
  /** sem ele, vem tudo */
  painel: PainelLogs.optional(),
  nivel: NivelLog.optional(),
  origem: z.string().trim().max(40).optional(),
  q: z.string().trim().max(200).optional(),
  antes: z.string().regex(/^\d+$/).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(100),
});
export type LogsQuery = z.infer<typeof LogsQuery>;
