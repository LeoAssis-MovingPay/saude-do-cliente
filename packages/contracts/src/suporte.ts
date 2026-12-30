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
/**
 * Trecho de conversa mandado pela rotina: comprido demais é cortado, não recusado. Uma mensagem longa não pode
 * derrubar o lote inteiro. Não deixa meio emoji no fim, que o banco não aceita.
 */
const trecho = (max: number) =>
  z
    .string()
    .trim()
    .transform((v) => (v.length > max ? v.slice(0, max).replace(/[\uD800-\uDBFF]$/, '') : v));
const dataHora = z
  .string()
  .datetime({ offset: true })
  .nullish()
  .transform((v) => v ?? null);

/**
 * Assunto da demanda ("repasse-atrasado"): o que junta pedidos iguais de clientes diferentes.
 * Sem acento, minúsculas, com hífen; quem manda pode escrever de qualquer jeito.
 */
export function normalizarAssunto(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
}
const assunto = z
  .string()
  .trim()
  .max(120)
  .nullish()
  .transform((v) => (v ? normalizarAssunto(v) || null : null));

const chaveDsmm = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^(DSMM|DSM)-\d+$/, 'use a chave da DSMM, ex.: DSMM-123')
  .nullable();

/** O que a demanda já traz pronto: resumo da conversa, trechos e as seções que viram a DSMM. */
export const ContextoDemanda = z.object({
  /** A história da conversa: o que pediram, o que já foi dito e o que falta. */
  resumo: opcional(3000),
  proximo_passo: opcional(500),
  problema: opcional(4000),
  como_replicar: opcional(4000),
  evidencias: opcional(4000),
  observacoes: opcional(4000),
  tipo_sugerido: z
    .enum(['bug', 'melhoria'])
    .nullish()
    .transform((v) => v ?? null),
  trechos: z
    .array(
      z.object({
        quando: z.string().datetime({ offset: true }),
        autor: opcional(120),
        lado: z.enum(['cliente', 'suporte']),
        texto: trecho(1000).pipe(z.string().min(1)),
      }),
    )
    .max(20)
    .default([]),
});
export type ContextoDemanda = z.infer<typeof ContextoDemanda>;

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
  assunto,
  /** Como o assunto aparece na tela: "Repasse atrasado". */
  assunto_rotulo: opcional(120),
  /** Id da conversa no Chatwoot: o mesmo assunto na mesma conversa não vira outra demanda. */
  conversa_ref: opcional(80),
  contexto: ContextoDemanda.nullish().transform((v) => v ?? null),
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
    assunto,
    dsmm_chave: chaveDsmm,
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

/** Contexto que o Grok montou para uma demanda que já existe, ou o aviso de que não conseguiu. */
export const ContextoPronto = z.union([
  z.object({ falhou: z.literal(true) }),
  z.object({
    titulo: opcional(200),
    assunto,
    assunto_rotulo: opcional(120),
    contexto: ContextoDemanda.refine((c) => !!c.resumo, 'contexto sem resumo'),
  }),
]);
export type ContextoPronto = z.infer<typeof ContextoPronto>;

// ---------------- Sem resposta ----------------

/** Foto das conversas, mandada pela rotina do grok-servidor (sem IA). `esperando_desde: null` = respondida. */
export const FotoConversas = z.object({
  conversas: z
    .array(
      z.object({
        conversa_ref: textoCurto(80),
        nome: opcional(200),
        /** JID do grupo ou telefone: o painel acha a empresa por ele. */
        jid: opcional(128),
        link: z.string().trim().url().max(1000).nullish(),
        ultima_msg_ref: textoCurto(128),
        ultima_em: z.string().datetime({ offset: true }),
        esperando_desde: dataHora,
        autor: opcional(120),
        trecho: trecho(400)
          .nullish()
          .transform((v) => v || null),
      }),
    )
    .max(1000),
  /** Quem falou em cada grupo: a tela Regras sugere como equipe quem aparece em vários. */
  participantes: z
    .array(
      z.object({
        conversa_ref: textoCurto(80),
        telefone: z.string().trim().max(40),
        nome: opcional(120),
      }),
    )
    .max(20_000)
    .default([]),
});
export type FotoConversas = z.infer<typeof FotoConversas>;

// ---------------- Problema em massa ----------------

/** Mais de `demandas` iguais no dia = em massa; `empresas` diferentes já é um aviso de "possível" (tela Regras). */
export type NivelMassa = 'possivel' | 'massa';
export function nivelMassa(
  demandas: number,
  empresas: number,
  limites: { demandas: number; empresas: number },
): NivelMassa | null {
  if (demandas > limites.demandas) return 'massa';
  if (empresas >= limites.empresas) return 'possivel';
  return null;
}

export const AtualizacaoMassa = z
  .object({
    /**
     * arquivado: acabou, mas o painel reabre e avisa se o assunto voltar a passar do limite.
     * descartado: não era problema em massa; o assunto deixa de contar até alguém voltar atrás.
     */
    status: z.enum(['aberto', 'arquivado', 'descartado']),
    /** Conclui também as demandas abertas ligadas a ele. */
    concluir_demandas: z.boolean(),
    observacao: opcional(500),
    /** Quem assume o problema também assume as demandas sem dono dele. */
    dono_id: textoCurto(80),
    dsmm_chave: chaveDsmm,
    /** Só arquivado: é a mesma causa deste outro problema, aberto ou arquivado. null desfaz. */
    vinculado_a: textoCurto(80).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'envie pelo menos um campo');
export type AtualizacaoMassa = z.infer<typeof AtualizacaoMassa>;

export const LeituraAvisos = z.object({ ids: z.array(z.coerce.number().int().positive()).min(1).max(500) });
export type LeituraAvisos = z.infer<typeof LeituraAvisos>;
