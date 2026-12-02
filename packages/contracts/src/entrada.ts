import { z } from 'zod';

/**
 * Entrada de clientes: rota única por onde chegam empresas, grupos e usuários novos ou alterados,
 * venham do Grok (Chatwoot), de planilha ou de outro sistema. O que não consegue entrar sozinho
 * vira pendência para alguém resolver na aba "Entrada de clientes".
 *
 * Refs (chaves estáveis de quem envia):
 * - empresa: `customer:<customers_id>`
 * - grupo:   `jid:<...@g.us>`
 * - usuário: `tel:+55...` (preferida), `planilha:<id>` ou `chatwoot:<contact_id>` (contatos @lid, sem telefone)
 */

export const LIMITE_REGISTROS_ENTRADA = 500;

const RefEmpresa = z.string().regex(/^customer:[^\s]{1,40}$/, 'ref de empresa: customer:<customers_id>');
const RefGrupo = z.string().regex(/^jid:[^\s]+@g\.us$/, 'ref de grupo: jid:<...@g.us>');
const RefUsuario = z
  .string()
  .regex(
    /^(tel|planilha|chatwoot):[^\s]{1,80}$/,
    'ref de usuário: tel:+55..., planilha:<id> ou chatwoot:<id>',
  );

const Opcional = (max: number) => z.string().trim().max(max).optional().nullable();
/** 1/0, "1"/"0", true/false, "ativo"/"inativo". Ausente = ativo. */
const Situacao = z.union([z.number(), z.string(), z.boolean()]).optional().nullable();

export const RegistroEmpresa = z.object({
  tipo: z.literal('empresa'),
  ref: RefEmpresa,
  nome: z.string().trim().min(1).max(200),
  razao_social: Opcional(200),
  cnpj: Opcional(20),
  situacao: Situacao,
});

export const RegistroGrupo = z.object({
  tipo: z.literal('grupo'),
  ref: RefGrupo,
  nome: Opcional(200),
  chatwoot_conversation_id: z.number().int().positive().optional().nullable(),
  /** Quando quem envia já sabe a empresa. Sem isso, tenta pelo nome do grupo. */
  empresa_ref: RefEmpresa.optional().nullable(),
});

export const RegistroUsuario = z.object({
  tipo: z.literal('usuario'),
  ref: RefUsuario,
  nome: Opcional(200),
  telefone: Opcional(40),
  email: Opcional(200),
  area: Opcional(80),
  chatwoot_contact_id: z.number().int().positive().optional().nullable(),
  empresa_ref: RefEmpresa.optional().nullable(),
  /** Texto livre que pode indicar a empresa (company_name do Chatwoot, assinatura). Só sugestão. */
  empresa_pista: Opcional(200),
  /** JIDs de grupos onde a pessoa fala. Sem empresa_ref, a empresa do grupo vale para ela. */
  grupos: z
    .array(z.string().regex(/@g\.us$/))
    .max(50)
    .optional()
    .nullable(),
  situacao: Situacao,
  /** Pessoa da MovingPay (teste, homologação): aparece no painel mas não pesa na saúde da empresa. */
  interno: z.boolean().optional().nullable(),
});

export const RegistroEntrada = z.discriminatedUnion('tipo', [
  RegistroEmpresa,
  RegistroGrupo,
  RegistroUsuario,
]);
export type RegistroEntrada = z.infer<typeof RegistroEntrada>;
export type RegistroEmpresa = z.infer<typeof RegistroEmpresa>;
export type RegistroGrupo = z.infer<typeof RegistroGrupo>;
export type RegistroUsuario = z.infer<typeof RegistroUsuario>;

export const LoteEntrada = z.object({
  /** De onde veio: chatwoot, planilha, manual... Aparece na pendência. */
  origem: z.string().trim().min(1).max(40).default('api'),
  /** true (padrão): só diz o que aconteceria, inclusive as pendências, sem gravar nada. */
  simular: z.boolean().default(true),
  registros: z.array(z.unknown()).min(1).max(LIMITE_REGISTROS_ENTRADA),
});
export type LoteEntrada = z.infer<typeof LoteEntrada>;

export const MOTIVOS_PENDENCIA = {
  empresa_nao_encontrada: 'Sem empresa',
  telefone_invalido: 'Telefone inválido',
  sem_nome: 'Sem nome',
  telefone_em_outra_empresa: 'Telefone em outra empresa',
  telefone_duplicado: 'Telefone duplicado',
} as const;
export type MotivoPendencia = keyof typeof MOTIVOS_PENDENCIA;

export interface AceitoEntrada {
  ref: string;
  tipo: RegistroEntrada['tipo'];
  acao: 'criado' | 'atualizado' | 'sem_mudanca';
  /** id no painel (empresa/usuário) ou jid do grupo. Em simulação de registro novo, null. */
  id: string | null;
}

export interface PendenciaEntrada {
  ref: string;
  tipo: RegistroEntrada['tipo'];
  motivo: MotivoPendencia;
  detalhe: string;
  /** Se o registro entrou mesmo assim (ex.: sem nome entra com nome provisório). */
  registro_entrou: boolean;
  /** id da pendência no painel. Em simulação, null. */
  pendencia_id: string | null;
}

export interface ResultadoEntrada {
  simulado: boolean;
  origem: string;
  aceitos: AceitoEntrada[];
  pendencias: PendenciaEntrada[];
  /** Registros que nem dá para guardar como pendência (formato errado). */
  erros: { indice: number; ref: string | null; erro: string }[];
  totais: { criados: number; atualizados: number; sem_mudanca: number; pendencias: number; erros: number };
}

// ---------- Tela de pendências ----------

export const FiltroPendencias = z.object({
  status: z.enum(['aberta', 'resolvida', 'ignorada']).default('aberta'),
  motivo: z.string().optional(),
  tipo: z.enum(['empresa', 'grupo', 'usuario', 'ticket']).optional(),
  busca: z.string().trim().max(100).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(200).default(50),
});
export type FiltroPendencias = z.infer<typeof FiltroPendencias>;

/**
 * Resolver várias pendências de uma vez:
 * - definir_empresa: grava o registro na empresa escolhida (sem empresa) ou move o usuário (telefone em outra empresa)
 * - manter: telefone em outra empresa, fica onde está
 * - mesclar: telefone duplicado da mesma pessoa; fica o cadastro com o 9º dígito e o histórico do outro vai junto
 * - resolvida: já corrigi na mão (editei o usuário), pode fechar
 * - ignorar: não é para entrar (fica registrado e não volta a abrir)
 * - reabrir: volta para aberta
 */
export const ResolverPendencias = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
  acao: z.enum(['definir_empresa', 'manter', 'mesclar', 'resolvida', 'ignorar', 'reabrir']),
  empresa_id: z.string().min(1).optional(),
});
export type ResolverPendencias = z.infer<typeof ResolverPendencias>;
