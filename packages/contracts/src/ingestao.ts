import { z } from 'zod';
import { Confianca, DataHora, Telefone } from './comum';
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

export const Ticket = z.object({
  chave: z.string().regex(/^[A-Z][A-Z0-9]+-\d+$/),
  resumo: z.string().max(255).optional(),
  solicitante: z.object({
    jira_account_id: z.string().optional(),
    email: z.string().email().optional(),
  }),
  organizacao: z.string().max(200).optional(),
  prioridade: z.enum(['critica', 'alta', 'media', 'baixa']),
  status: z.enum(['aberto', 'aguardando_cliente', 'resolvido', 'cancelado']),
  criado_em: DataHora,
  primeira_resposta_em: DataHora.nullable().optional(),
  resolvido_em: DataHora.nullable().optional(),
  reaberturas: z.number().int().min(0).default(0),
  dsmm_vinculados: z.array(z.string()).default([]),
  motivo: CodigoMotivo.optional(),
  motivo_confianca: Confianca.optional(),
});

export const LoteJira = z.object({
  lote_id: z.string().min(3).max(120),
  tickets: z.array(Ticket).max(10_000),
  sugestoes: z.array(Sugestao).default([]),
});
export type LoteJira = z.infer<typeof LoteJira>;
export type TicketJira = z.infer<typeof Ticket>;
