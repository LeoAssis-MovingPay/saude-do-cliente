import { z } from 'zod';

/** YYYY-MM */
const Mes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'use YYYY-MM');

/**
 * TPV mensal por empresa, enviado pelo Grok (lido do ebdb) ou pelo sync.
 * A empresa vem pelo customer_id (id da planilha de empresas) ou pelo id do painel.
 * Valor em reais (`valor`) ou em centavos (`valor_centavos`). Reenviar o mesmo mês substitui o valor.
 * Linhas da mesma empresa e mês no mesmo lote são somadas (ex.: GREG PAY antiga + nova).
 */
export const ItemTpv = z
  .object({
    customer_id: z.union([z.string(), z.number()]).transform(String).optional(),
    empresa_id: z.string().optional(),
    mes: Mes,
    valor: z.number().nonnegative().optional(),
    valor_centavos: z.number().int().nonnegative().optional(),
    transacoes: z.number().int().nonnegative().optional(),
  })
  .refine((i) => i.customer_id || i.empresa_id, 'informe customer_id ou empresa_id')
  .refine((i) => i.valor != null || i.valor_centavos != null, 'informe valor (reais) ou valor_centavos');
export type ItemTpv = z.infer<typeof ItemTpv>;

export const LoteTpv = z.object({
  itens: z.array(ItemTpv).min(1).max(10_000),
  /** Recusa o lote (409) se algum mês que o painel já tem vier mais de 5% diferente. */
  conferir: z.boolean().default(false),
  fonte: z.string().max(40).default('grok'),
});
export type LoteTpv = z.infer<typeof LoteTpv>;

export const NivelTpvEntrada = z.object({
  letra: z.string().regex(/^[A-Z]$/),
  nome: z.string().trim().min(1).max(40),
  minimo_centavos: z.number().int().nonnegative(),
  peso: z.number().positive().max(5),
});
/** Lista completa dos níveis (substitui a atual). Precisa de um nível com mínimo 0. */
export const NiveisTpv = z
  .array(NivelTpvEntrada)
  .min(2)
  .max(8)
  .refine((ns) => new Set(ns.map((n) => n.letra)).size === ns.length, 'letras repetidas')
  .refine((ns) => ns.some((n) => n.minimo_centavos === 0), 'um nível precisa ter mínimo 0 (o menor)');
export type NiveisTpv = z.infer<typeof NiveisTpv>;

export const ConfigTpv = z
  .object({
    janela: z.enum(['mes_fechado', 'media_3m']),
    alerta_queda_pct: z.number().int().min(1).max(100),
    limites: z.object({
      p1: z.number().int().min(1).max(100),
      p2: z.number().int().min(1).max(100),
      p3: z.number().int().min(1).max(100),
      p4: z.number().int().min(1).max(100),
    }),
  })
  .refine((c) => c.limites.p1 > c.limites.p2 && c.limites.p2 > c.limites.p3 && c.limites.p3 > c.limites.p4, {
    message: 'limites precisam cair de P1 para P4',
    path: ['limites'],
  });
export type ConfigTpv = z.infer<typeof ConfigTpv>;

export const ExcecaoTpv = z.object({
  empresa_id: z.string(),
  letra: z.string().regex(/^[A-Z]$/),
  motivo: z.string().trim().min(3).max(500),
  /** YYYY-MM-DD; sem data, vale até ser removida. */
  valido_ate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  por: z.string().trim().max(80).optional(),
});
export type ExcecaoTpv = z.infer<typeof ExcecaoTpv>;
