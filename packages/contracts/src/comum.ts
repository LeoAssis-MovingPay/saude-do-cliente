import { z } from 'zod';

/** Data e hora ISO 8601 com fuso. Ex.: 2026-11-28T17:42:10-03:00 */
export const DataHora = z.string().datetime({ offset: true });

/** Telefone em E.164. Ex.: +5511999990001 */
export const Telefone = z
  .string()
  .regex(/^\+[1-9]\d{7,14}$/, 'telefone deve estar em E.164, ex.: +5511999990001');

/** Confiança de uma classificação feita pelo Grok, de 0 a 1. */
export const Confianca = z.number().min(0).max(1);

export const Faixa = z.enum(['risco', 'atencao', 'saudavel']);
export type Faixa = z.infer<typeof Faixa>;

export const Gravidade = z.enum(['baixa', 'media', 'alta']);
export type Gravidade = z.infer<typeof Gravidade>;

export const PrioridadeChatwoot = z.enum(['none', 'low', 'medium', 'high', 'urgent']);
export type PrioridadeChatwoot = z.infer<typeof PrioridadeChatwoot>;

/** Converte o remoteJid da Evolution (5511999990001@s.whatsapp.net) em E.164. */
export function telefoneDeJid(jid: string): string | null {
  const m = /^(\d{8,15})@s\.whatsapp\.net$/.exec(jid);
  return m ? `+${m[1]}` : null;
}

/** Resumo devolvido por toda rota de ingestão. */
export const ResumoIngestao = z.object({
  lote_id: z.string(),
  aceitos: z.number().int(),
  duplicados: z.number().int(),
  rejeitados: z.array(z.object({ chave: z.string(), erro: z.string() })),
  telefones_sem_vinculo: z.array(Telefone),
});
export type ResumoIngestao = z.infer<typeof ResumoIngestao>;
