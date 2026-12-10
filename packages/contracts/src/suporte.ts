import { z } from 'zod';

/**
 * Modo Suporte: demandas (o trabalho do time) e impedimentos (problemas internos que travam o trabalho).
 * O que vem de fora (Grok, Slack) entra em 'triagem'; o que uma pessoa cria no painel já entra na fila.
 */
export const StatusDemanda = z.enum([
  'triagem',
  'sem_dono',
  'em_andamento',
  'aguardando_cliente',
  'aguardando_dev',
  'concluida',
  'descartada',
]);
export type StatusDemanda = z.infer<typeof StatusDemanda>;

export const PrioridadeDemanda = z.enum(['critica', 'alta', 'media', 'baixa']);
export type PrioridadeDemanda = z.infer<typeof PrioridadeDemanda>;

export const OrigemDemanda = z.enum(['manual', 'slack', 'whatsapp', 'jira']);
export type OrigemDemanda = z.infer<typeof OrigemDemanda>;

const textoCurto = (max: number) => z.string().trim().min(1).max(max);
const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const dataHora = z
  .string()
  .datetime({ offset: true })
  .nullish()
  .transform((v) => v ?? null);

export const NovaDemanda = z.object({
  titulo: textoCurto(200),
  descricao: opcional(5000),
  origem: OrigemDemanda.default('manual'),
  /** id da mensagem/thread na origem (ts do Slack, id do WhatsApp, chave do Jira): evita duplicar. */
  origem_ref: opcional(200),
  origem_link: z.string().trim().url().max(1000).nullish(),
  prioridade: PrioridadeDemanda.default('media'),
  empresa_id: opcional(80),
  solicitante: opcional(200),
  dono_id: opcional(80),
  ticket_chave: opcional(40),
  prazo_em: dataHora,
});
export type NovaDemanda = z.infer<typeof NovaDemanda>;

export const AtualizacaoDemanda = z
  .object({
    titulo: textoCurto(200),
    descricao: opcional(5000),
    status: StatusDemanda,
    prioridade: PrioridadeDemanda,
    empresa_id: opcional(80),
    dono_id: opcional(80),
    ticket_chave: opcional(40),
    prazo_em: dataHora,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'envie pelo menos um campo');
export type AtualizacaoDemanda = z.infer<typeof AtualizacaoDemanda>;

export const ComentarioDemanda = z.object({ texto: textoCurto(5000) });
export type ComentarioDemanda = z.infer<typeof ComentarioDemanda>;

export const DemandasQuery = z.object({
  /** vários separados por vírgula */
  status: z.string().trim().max(200).optional(),
  dono: z.string().trim().max(80).optional(),
  empresa_id: z.string().trim().max(80).optional(),
  q: z.string().trim().max(200).optional(),
  /** concluídas/descartadas dos últimos N dias (padrão 7) */
  dias_fechadas: z.coerce.number().int().min(0).max(365).default(7),
});
export type DemandasQuery = z.infer<typeof DemandasQuery>;

export const TipoImpedimento = z.enum([
  'acesso',
  'infraestrutura',
  'ferramenta',
  'dependencia',
  'processo',
  'outro',
]);
export type TipoImpedimento = z.infer<typeof TipoImpedimento>;
export const StatusImpedimento = z.enum(['aberto', 'escalado', 'resolvido']);
export type StatusImpedimento = z.infer<typeof StatusImpedimento>;

export const NovoImpedimento = z.object({
  titulo: textoCurto(200),
  descricao: opcional(5000),
  tipo: TipoImpedimento.default('acesso'),
  /** o que está bloqueado: "Banco MySQL de produção", "Warpgate", "Permissão no Jira"... */
  recurso: opcional(200),
  alcance: z.enum(['pessoa', 'time']).default('time'),
  /** quem destrava: Infra, Dev, TI, gestor... */
  responsavel: opcional(200),
  origem: z.enum(['manual', 'slack']).default('manual'),
  origem_ref: opcional(200),
  origem_link: z.string().trim().url().max(1000).nullish(),
  /** demandas que ficam travadas por ele */
  demanda_ids: z.array(z.string().trim().min(1).max(80)).max(200).default([]),
});
export type NovoImpedimento = z.infer<typeof NovoImpedimento>;

export const AtualizacaoImpedimento = z
  .object({
    titulo: textoCurto(200),
    descricao: opcional(5000),
    tipo: TipoImpedimento,
    recurso: opcional(200),
    alcance: z.enum(['pessoa', 'time']),
    responsavel: opcional(200),
    status: StatusImpedimento,
    resolucao: opcional(2000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'envie pelo menos um campo');
export type AtualizacaoImpedimento = z.infer<typeof AtualizacaoImpedimento>;

export const VinculoImpedimento = z.object({ demanda_id: z.string().trim().min(1).max(80) });
export type VinculoImpedimento = z.infer<typeof VinculoImpedimento>;

export const ImpedimentosQuery = z.object({
  status: z.enum(['abertos', 'resolvidos', 'todos']).default('abertos'),
  limite: z.coerce.number().int().min(1).max(500).default(200),
});
export type ImpedimentosQuery = z.infer<typeof ImpedimentosQuery>;
