import { z } from 'zod';
import { Confianca, Gravidade, Telefone } from './comum';
import { CodigoMotivo } from './motivos';

const base = {
  /** Chave idempotente criada pelo Grok. Sugestão rejeitada não volta com a mesma chave. */
  chave: z.string().min(3).max(200),
  confianca: Confianca.optional(),
};

export const SugestaoAtrito = z.object({
  ...base,
  tipo: z.literal('atrito'),
  empresa_id: z.string().optional(),
  telefones: z.array(Telefone).default([]),
  gravidade: Gravidade,
  titulo: z.string().min(3).max(140),
  /** Opcionais: o que o Grok já souber. A pessoa pode trocar ao aprovar. */
  descricao: z.string().max(2000).optional(),
  tipo_atrito: z.string().max(40).optional(),
  motivo: CodigoMotivo.optional(),
  evidencia: z.object({
    trecho: z.string().max(200),
    msg_ids: z.array(z.string()).default([]),
    conversa_id: z.string().optional(),
  }),
  confianca: Confianca.refine((c) => c >= 0.6, 'atrito só com confiança >= 0.6'),
});

export const SugestaoVinculo = z.object({
  ...base,
  tipo: z.literal('vinculo'),
  telefone: Telefone,
  grupo_jid: z.string().optional(),
  conversa_id: z.string().optional(),
  nome_sugerido: z.string().max(120).optional(),
  area_sugerida: z.string().max(80).optional(),
  chatwoot_contact_id: z.number().int().positive().optional(),
  email: z.string().max(200).optional(),
});

export const SugestaoMotivo = z.object({
  ...base,
  tipo: z.literal('motivo'),
  descricao: z.string().min(3).max(200),
  exemplos: z.array(z.string().max(140)).max(3).default([]),
  motivo_mais_proximo: CodigoMotivo.optional(),
});

export const Sugestao = z.discriminatedUnion('tipo', [SugestaoAtrito, SugestaoVinculo, SugestaoMotivo]);
export type Sugestao = z.infer<typeof Sugestao>;
export type SugestaoAtrito = z.infer<typeof SugestaoAtrito>;
