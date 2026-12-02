import { z } from 'zod';
import { DataHora, FaixaSaude, PrioridadeChatwoot, Telefone } from './comum';

export const LookupQuery = z
  .object({
    telefone: Telefone.optional(),
    chatwoot_contact_id: z.coerce.number().int().positive().optional(),
    grupo_jid: z.string().optional(),
  })
  .refine(
    (q) => [q.telefone, q.chatwoot_contact_id, q.grupo_jid].filter((v) => v !== undefined).length === 1,
    {
      message: 'informe exatamente um entre telefone, chatwoot_contact_id ou grupo_jid',
    },
  );
export type LookupQuery = z.infer<typeof LookupQuery>;

export const ResumoSaude = z.object({
  id: z.string(),
  nome: z.string(),
  /** null quando faixa = sem_dados. */
  score: z.number().int().min(0).max(100).nullable(),
  faixa: FaixaSaude,
  tendencia_7d: z.number().int(),
});

export const AcaoSugerida = z.object({
  /** null = não mexer na prioridade. */
  prioridade_chatwoot: PrioridadeChatwoot.nullable(),
  motivo_prioridade: z.string().nullable(),
  atributos_contato: z.record(z.union([z.string(), z.number(), z.null()])),
  labels: z.array(z.string()),
  nota: z.object({ gerar: z.boolean(), chave: z.string(), pontos: z.array(z.string()) }),
});
export type AcaoSugerida = z.infer<typeof AcaoSugerida>;

export const RespostaLookup = z.object({
  calculado_em: DataHora.nullable(),
  usuario: ResumoSaude.nullable(),
  empresa: ResumoSaude.extend({ responsavel: z.string().nullable() }).nullable(),
  acao_sugerida: AcaoSugerida.nullable(),
  nao_vinculado: z.boolean(),
});
export type RespostaLookup = z.infer<typeof RespostaLookup>;

export const LoteLookup = z.object({ telefones: z.array(Telefone).min(1).max(100) });

export const MudancasQuery = z.object({ desde: DataHora });

/** Um componente do score: o que tirou pontos e quanto. Alimenta "Por que está em 38". */
export const ComponenteScore = z.object({
  regra: z.string(),
  texto: z.string(),
  fonte: z.string(),
  pontos: z.number(),
  maximo: z.number(),
});
export type ComponenteScore = z.infer<typeof ComponenteScore>;
