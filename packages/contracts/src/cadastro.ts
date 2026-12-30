import { z } from 'zod';
import { normalizarTelefone } from './comum';

/** Normaliza nomes para comparação: minúsculas, sem acento, sem pontuação, espaços simples. */
export function normalizarNome(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const Texto = (max: number) => z.string().trim().min(1).max(max);
const TextoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const EmpresaEntrada = z.object({
  /** customers_id do sistema da MovingPay. Chave para importações repetidas. */
  customer_id: TextoOpcional(40),
  nome: Texto(200),
  cnpj: TextoOpcional(20),
  responsavel: TextoOpcional(120),
  jira_organizacao: TextoOpcional(200),
  ativo: z.boolean().default(true),
  /** Empresa da própria MovingPay (teste, homologação, grupos internos). Sem o campo, não muda. */
  interna: z.boolean().optional(),
  /** Não registra URs: fora da nota, dos casos críticos e da carteira da registradora. Sem o campo, não muda. */
  nao_usa_ur: z.boolean().optional(),
});
export type EmpresaEntrada = z.infer<typeof EmpresaEntrada>;

/** Traz para a empresa quem já está cadastrado em outra. */
export const VincularUsuarios = z.object({ usuario_ids: z.array(z.string().min(1).max(80)).min(1).max(100) });
export type VincularUsuarios = z.infer<typeof VincularUsuarios>;

export const UsuarioEntrada = z.object({
  empresa_id: z.string().min(1),
  nome: Texto(120),
  area: TextoOpcional(80),
  telefone: z
    .string()
    .optional()
    .nullable()
    .transform((v, ctx) => {
      if (!v) return null;
      const t = normalizarTelefone(v);
      if (!t) ctx.addIssue({ code: 'custom', message: `telefone inválido: ${v}` });
      return t;
    }),
  email: z
    .string()
    .trim()
    .email()
    .optional()
    .nullable()
    .or(z.literal(''))
    .transform((v) => (v ? v.toLowerCase() : null)),
  jira_account_id: TextoOpcional(128),
  chatwoot_contact_id: z.coerce.number().int().positive().optional().nullable(),
  ativo: z.boolean().default(true),
  /** Pessoa da MovingPay (teste, homologação): não pesa na saúde da empresa. Ausente = não mexe. */
  interno: z.boolean().optional(),
});
export type UsuarioEntrada = z.infer<typeof UsuarioEntrada>;

export const GrupoEntrada = z.object({
  jid: z.string().regex(/@g\.us$/, 'JID de grupo termina com @g.us'),
  nome: TextoOpcional(200),
  empresa_id: z.string().nullable(),
});
export type GrupoEntrada = z.infer<typeof GrupoEntrada>;

/** Importação por planilha: o CSV vai como texto. `simular` mostra o resultado sem gravar. */
export const ImportacaoCsv = z.object({
  csv: z.string().min(1).max(20_000_000),
  simular: z.boolean().default(true),
});
export type ImportacaoCsv = z.infer<typeof ImportacaoCsv>;

export interface ResultadoImportacao {
  simulado: boolean;
  criados: number;
  atualizados: number;
  ignorados: number;
  /** Empresas criadas automaticamente só com o customers_id (o nome vem depois, na planilha de empresas). */
  empresas_criadas: number;
  /** Linhas que não entraram. Lista limitada a 500; o total fica em `total_erros`. */
  erros: { linha: number; erro: string }[];
  total_erros: number;
  /** Linhas que entraram com algum ajuste (ex.: telefone repetido em outra empresa, e-mail inválido). */
  avisos: { linha: number; aviso: string }[];
  total_avisos: number;
  /** Amostra do que seria gravado, para a prévia na tela. */
  amostra: Record<string, unknown>[];
}

/** Cadastro de usuários em lote pelo Grok: mesmos campos da planilha de usuários. */
export const UsuarioLote = z.object({
  customers_id: z.union([z.string(), z.number()]).transform(String).optional().nullable(),
  empresa: z.string().optional().nullable(),
  nome: z.string().trim().min(1).max(120),
  email: z.string().optional().nullable(),
  celular: z.string().optional().nullable(),
  telefone: z.string().optional().nullable(),
  area: z.string().optional().nullable(),
  chatwoot_contact_id: z.number().int().positive().optional().nullable(),
  situacao: z.union([z.number(), z.string()]).optional().nullable(),
});
export type UsuarioLote = z.infer<typeof UsuarioLote>;
export const LoteUsuarios = z.object({
  usuarios: z.array(UsuarioLote).min(1).max(20_000),
  simular: z.boolean().default(true),
});
export type LoteUsuarios = z.infer<typeof LoteUsuarios>;

/** Exclusão exige digitar o nome exatamente como está cadastrado (sem diferenciar maiúsculas). */
export const ConfirmacaoExclusao = z.object({ confirmacao: z.string().trim().min(1).max(200) });
export type ConfirmacaoExclusao = z.infer<typeof ConfirmacaoExclusao>;

export function confirmacaoConfere(digitado: string, nome: string): boolean {
  return digitado.trim().toLocaleLowerCase('pt-BR') === nome.trim().toLocaleLowerCase('pt-BR');
}

// ---------- Sincronização vinda do Grok (Chatwoot) ----------

export const ContatoChatwoot = z.object({
  chatwoot_contact_id: z.number().int().positive(),
  nome: z.string().trim().max(200).optional().nullable(),
  telefone: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  /** Empresa como aparece no Chatwoot (campo empresa, atributo ou label), se houver. */
  empresa: z.string().max(200).optional().nullable(),
});
export const SyncContatosChatwoot = z.object({ contatos: z.array(ContatoChatwoot).min(1).max(5000) });
export type SyncContatosChatwoot = z.infer<typeof SyncContatosChatwoot>;

export const GrupoChatwoot = z.object({
  jid: z.string().regex(/@g\.us$/),
  nome: z.string().max(200).optional().nullable(),
  chatwoot_conversation_id: z.number().int().positive().optional().nullable(),
});
export const SyncGruposChatwoot = z.object({ grupos: z.array(GrupoChatwoot).min(1).max(5000) });
export type SyncGruposChatwoot = z.infer<typeof SyncGruposChatwoot>;

export interface ResultadoSyncContatos {
  vinculados: number;
  ja_vinculados: number;
  sugestoes_criadas: number;
  sem_telefone: number;
}

export interface ResultadoSyncGrupos {
  vinculados_por_nome: number;
  ja_cadastrados: number;
  pendentes: number;
}
