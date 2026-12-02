import { z } from 'zod';
import { Confianca, DataHora, Telefone } from './comum';
import { prioridadeDoJira } from './jira';
import { CodigoMotivo } from './motivos';
import { Sugestao } from './sugestoes';

// ---------- WhatsApp ----------

export const MensagemWhatsapp = z.object({
  /** ID da mensagem no WhatsApp (no Chatwoot costuma estar em source_id). Chave de idempotência. */
  msg_id: z.string().min(1).max(128),
  telefone: Telefone,
  enviada_em: DataHora,
  responde_a: z.string().max(128).optional(),
});

export const Atendimento = z.object({
  atendimento_ref: z.string().min(3).max(200),
  motivo: CodigoMotivo,
  motivo_confianca: Confianca.optional(),
  /** Quem classificou: palavra_chave (sync) < bot (Grok) < manual (pessoa). Origem menor não sobrescreve maior. */
  motivo_origem: z.enum(['palavra_chave', 'bot', 'manual']).default('bot'),
  resumo: z.string().max(140).optional(),
  status: z.enum(['aberto', 'resolvido']).default('aberto'),
  mensagens: z.array(MensagemWhatsapp).min(1).max(5000),
});

export const Participante = z.object({
  telefone: Telefone,
  lado: z.enum(['cliente', 'suporte']),
  nome_exibido: z.string().max(120).optional(),
});

export const Conversa = z.object({
  /** JID do grupo ou telefone, para conversa direta. */
  conversa_id: z.string().min(3).max(128),
  chatwoot_conversation_id: z.number().int().positive().optional(),
  tipo: z.enum(['grupo', 'direta']),
  nome: z.string().max(200).optional(),
  participantes: z.array(Participante).min(1),
  atendimentos: z.array(Atendimento).default([]),
});

export const LoteWhatsapp = z.object({
  lote_id: z.string().min(3).max(120),
  periodo: z.object({ inicio: DataHora, fim: DataHora }).optional(),
  conversas: z.array(Conversa).max(10_000),
  sugestoes: z.array(Sugestao).default([]),
});
export type LoteWhatsapp = z.infer<typeof LoteWhatsapp>;
export type ConversaWhatsapp = z.infer<typeof Conversa>;
export type AtendimentoWhatsapp = z.infer<typeof Atendimento>;

// ---------- Jira ----------

const Prioridade = z.preprocess(
  (v) => (typeof v === 'string' ? (prioridadeDoJira(v) ?? v) : v),
  z.enum(['critica', 'alta', 'media', 'baixa']),
);

export const VinculoTicket = z.object({
  chave: z.string().regex(/^[A-Z][A-Z0-9]+-\d+$/),
  /** Texto do link como o Jira mostra: "relates to", "is escalated to", "is caused by"... */
  tipo: z.string().max(80).optional(),
  direcao: z.enum(['inward', 'outward']).optional(),
});

export const Ticket = z
  .object({
    chave: z.string().regex(/^[A-Z][A-Z0-9]+-\d+$/),
    resumo: z.string().max(255).optional(),
    /** Nome do issuetype: Support, Bug, Nova função, Feature, Melhoria, Tarefa... */
    tipo: z.string().max(80).optional(),
    solicitante: z
      .object({
        jira_account_id: z.string().optional(),
        account_id: z.string().optional(),
        email: z.string().email().optional(),
      })
      .default({}),
    organizacao: z.string().max(200).optional(),
    /** Organizations do JSM (customfield_10002). */
    organizacoes: z
      .array(
        z.union([
          z.string(),
          z.object({ id: z.union([z.string(), z.number()]).optional(), nome: z.string().optional() }),
        ]),
      )
      .default([]),
    /** Quando quem envia já sabe a empresa: customer:<customers_id>. */
    empresa_ref: z
      .string()
      .regex(/^customer:[^\s]{1,40}$/)
      .optional(),
    prioridade: Prioridade,
    /** Painel (aberto, aguardando_cliente, resolvido, cancelado) ou o nome do status no Jira. */
    status: z.string().min(1).max(80),
    status_categoria: z.enum(['new', 'indeterminate', 'done']).optional(),
    resolucao: z.string().max(80).nullable().optional(),
    criado_em: DataHora,
    primeira_resposta_em: DataHora.nullable().optional(),
    resolvido_em: DataHora.nullable().optional(),
    reaberturas: z.number().int().min(0).default(0),
    vinculos: z.array(VinculoTicket).max(200).default([]),
    /** Formato antigo: só as chaves de DSMM ligados. Vira `vinculos`. */
    dsmm_vinculados: z.array(z.string()).default([]),
    motivo: CodigoMotivo.optional(),
    motivo_confianca: Confianca.optional(),
  })
  .superRefine((t, ctx) => {
    const doPainel = ['aberto', 'aguardando_cliente', 'resolvido', 'cancelado'].includes(t.status);
    if (!doPainel && !t.status_categoria)
      ctx.addIssue({
        code: 'custom',
        path: ['status_categoria'],
        message: 'com o nome do status do Jira, mande também status_categoria (new | indeterminate | done)',
      });
  });

export const LoteJira = z.object({
  lote_id: z.string().min(3).max(120),
  /** true: devolve o resumo sem gravar nada. */
  simular: z.boolean().default(false),
  tickets: z.array(Ticket).max(10_000),
  sugestoes: z.array(Sugestao).default([]),
});
export type LoteJira = z.infer<typeof LoteJira>;
export type TicketJira = z.infer<typeof Ticket>;
