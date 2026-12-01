import { z } from 'zod';
import { DataHora } from './comum';

export const TipoAcao = z.enum(['prioridade', 'atributos', 'labels', 'nota', 'ignorada']);

export const RegistroAcao = z.object({
  chave: z.string().min(3).max(200),
  tipo: TipoAcao,
  chatwoot_conversation_id: z.number().int().positive().optional(),
  empresa_id: z.string().optional(),
  usuario_id: z.string().optional(),
  de: z.unknown().nullable().optional(),
  para: z.unknown().nullable().optional(),
  baseado_em_score: z.number().int().min(0).max(100).optional(),
  resultado: z.enum(['ok', 'erro']).default('ok'),
  erro: z.string().max(500).optional(),
  executado_em: DataHora,
});
export type RegistroAcao = z.infer<typeof RegistroAcao>;
