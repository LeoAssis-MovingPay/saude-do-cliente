import { z } from 'zod';
import { Gravidade } from './comum';
import { CodigoMotivo } from './motivos';

/** Tipos de atrito: os mesmos no lançamento manual e na aprovação de sugestão do Grok. */
export const TipoAtrito = z.enum(['operacional', 'atendimento', 'produto', 'comercial', 'relacionamento']);
export type TipoAtrito = z.infer<typeof TipoAtrito>;

/** Canais de uma interação lançada à mão (fora do WhatsApp monitorado e do Jira). */
export const CanalInteracao = z.enum(['ligacao', 'email', 'reuniao', 'whatsapp_fora']);
export type CanalInteracao = z.infer<typeof CanalInteracao>;

const instante = z.string().datetime({ offset: true });
/** Quem lançou (nome da pessoa). Sem ele, fica o nome do token. */
const por = z.string().trim().max(80).optional();

export const NovoAtrito = z.object({
  empresa_id: z.string(),
  usuario_id: z.string().nullable().default(null),
  tipo: z.string().min(2).max(40),
  gravidade: Gravidade,
  titulo: z.string().min(3).max(140),
  descricao: z.string().max(2000).optional(),
  referencia: z.string().max(200).optional(),
  ocorrido_em: instante,
  por,
});
export type NovoAtrito = z.infer<typeof NovoAtrito>;

/** Ligação, e-mail, reunião: entra como atendimento e conta nas métricas como os do WhatsApp. */
export const NovaInteracao = z
  .object({
    empresa_id: z.string(),
    usuario_id: z.string().nullable().default(null),
    canal: CanalInteracao,
    motivo: CodigoMotivo,
    resumo: z.string().max(2000).optional(),
    recebido_em: instante,
    respondido_em: instante.optional(),
    por,
  })
  .refine((i) => !i.respondido_em || i.respondido_em >= i.recebido_em, {
    message: 'respondido_em antes de recebido_em',
    path: ['respondido_em'],
  });
export type NovaInteracao = z.infer<typeof NovaInteracao>;

export const NovaNota = z.object({
  empresa_id: z.string(),
  usuario_id: z.string().nullable().default(null),
  texto: z.string().min(1).max(4000),
  por,
});
export type NovaNota = z.infer<typeof NovaNota>;

/** Elogio ou feedback do cliente. Ligado ao usuário que fez; conta também na empresa dele. */
export const NovoElogio = z.object({
  empresa_id: z.string(),
  usuario_id: z.string().nullable().default(null),
  tipo: z.enum(['elogio', 'feedback']),
  canal: z.string().max(40).optional(),
  texto: z.string().min(3).max(2000),
  ocorrido_em: instante,
  por,
});
export type NovoElogio = z.infer<typeof NovoElogio>;
