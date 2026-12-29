import { z } from 'zod';
import { Telefone } from './comum';

/**
 * Regras do modo Suporte, editadas na tela Regras e obedecidas pela rotina `demandas` do grok-servidor.
 * Todo campo tem padrão: regra nova entra sem quebrar o que já está salvo.
 */
const instrucao = z.string().trim().max(3000).default('');
export const INTERVALOS_ROTINA = [5, 10, 15, 30, 60, 120] as const;
/** 0 = não encerra por tempo. */
export const DIAS_PARADA = [0, 15, 30, 45, 60, 90] as const;
export const INTERVALOS_ENCERRAR_H = [1, 2, 4, 6, 12, 24] as const;

/** Onde o time entra no Chatwoot. Trocar aqui só muda o padrão; o valor de verdade fica na tela Regras. */
export const CHATWOOT_PADRAO = 'https://chatwoot.movingpay.corp';

/** Só a origem ("https://chat.empresa.com"): quem cola o link de uma conversa inteira também acerta. */
const enderecoChatwoot = z
  .string()
  .trim()
  .max(1000)
  .default('')
  .transform((v, ctx) => {
    if (!v) return CHATWOOT_PADRAO;
    const m = /^(https?:\/\/)?([a-z0-9][a-z0-9.-]*(?::\d{1,5})?)(?:[/?#].*)?$/i.exec(v);
    if (m) return `${(m[1] ?? 'https://').toLowerCase()}${(m[2] ?? '').toLowerCase()}`;
    ctx.addIssue({ code: 'custom', message: 'endereço inválido; ex.: https://chatwoot.movingpay.corp' });
    return z.NEVER;
  });

export const RegrasSuporte = z.object({
  demanda: z
    .object({
      /** Minutos parado até virar demanda. */
      espera_min: z.number().int().min(5).max(1440).default(30),
      /** "Vou verificar" sem retorno também conta. */
      promessas: z.boolean().default(true),
      considerar: instrucao,
      nao_considerar: instrucao,
      prioridades: instrucao,
    })
    .default({}),
  rotina: z
    .object({
      ativa: z.boolean().default(true),
      /** Desligada: só atualiza Sem resposta, não chama o Grok. */
      ia: z.boolean().default(true),
      intervalo_min: z
        .number()
        .refine((n) => (INTERVALOS_ROTINA as readonly number[]).includes(n), 'intervalo fora da lista')
        .default(10),
      /** Horário de Brasília, em horas cheias. 0 a 24 = o dia todo. */
      inicio_h: z.number().int().min(0).max(23).default(0),
      fim_h: z.number().int().min(1).max(24).default(24),
      /** 0 = domingo. */
      dias: z
        .array(z.number().int().min(0).max(6))
        .min(1, 'escolha pelo menos um dia')
        .default([0, 1, 2, 3, 4, 5, 6])
        .transform((d) => [...new Set(d)].sort()),
    })
    .refine((r) => r.inicio_h < r.fim_h, { message: 'o início tem que ser antes do fim', path: ['fim_h'] })
    .default({}),
  /** Rotina separada, que encerra o que já acabou. Usa o horário e os dias de `rotina`. */
  encerramento: z
    .object({
      ativa: z.boolean().default(true),
      /** Desligada: só encerra o óbvio (o suporte respondeu, ou foi só agradecimento). */
      ia: z.boolean().default(true),
      intervalo_h: z
        .number()
        .refine((n) => (INTERVALOS_ENCERRAR_H as readonly number[]).includes(n), 'intervalo fora da lista')
        .default(2),
      /** Sem resposta parada há tantos dias sai da lista. */
      dias_parada: z
        .number()
        .refine((n) => (DIAS_PARADA as readonly number[]).includes(n), 'prazo fora da lista')
        .default(30),
      /** Demanda resolvida: só sugerir, concluir as que não têm dono, ou concluir todas. */
      demandas: z.enum(['sugerir', 'sem_dono', 'todas']).default('sem_dono'),
    })
    .default({}),
  links: z
    .object({
      /** Endereço que o time usa para entrar no Chatwoot. Vazio volta ao padrão. */
      chatwoot: enderecoChatwoot,
    })
    .default({}),
  massa: z
    .object({
      /** Mais que isso no dia = em massa. */
      demandas: z.number().int().min(2).max(500).default(10),
      /** Tantas empresas diferentes = possível. */
      empresas: z.number().int().min(2).max(100).default(3),
    })
    .default({}),
  /** Casos críticos do painel de Saúde que entram sozinhos na Triagem. */
  criticos: z
    .object({
      registradora: z.boolean().default(true),
      /** Concluída e o cliente continua crítico: volta depois de tantos dias. 0 = não volta. */
      voltar_dias: z.number().int().min(0).max(60).default(7),
    })
    .default({}),
});
export type RegrasSuporte = z.infer<typeof RegrasSuporte>;
export const REGRAS_PADRAO: RegrasSuporte = RegrasSuporte.parse({});

/**
 * Troca o endereço do link da conversa pelo que o time usa. O navegador guarda o login por endereço: com o IP do
 * servidor, o Chatwoot pede login mesmo para quem já entrou pelo nome. Link que não é de conversa fica igual.
 */
export function linkDaConversa(link: string, chatwoot: string): string;
export function linkDaConversa(link: string | null, chatwoot: string): string | null;
export function linkDaConversa(link: string | null, chatwoot: string): string | null {
  const caminho =
    link && /^https?:\/\/[^/]+(\/app\/accounts\/\d+\/(?:[\w-]+\/)*conversations\/\d+.*)$/.exec(link)?.[1];
  return caminho && chatwoot ? `${chatwoot}${caminho}` : link;
}

/** O que está no banco pode ser de uma versão antiga: se não servir mais, vale o padrão. */
export function lerRegras(v: unknown): RegrasSuporte {
  const r = RegrasSuporte.safeParse(v ?? {});
  return r.success ? r.data : REGRAS_PADRAO;
}

export const NovoMembroEquipe = z.object({
  telefone: Telefone,
  nome: z.string().trim().min(1, 'informe o nome').max(120),
});
export type NovoMembroEquipe = z.infer<typeof NovoMembroEquipe>;
export const TelefoneEquipe = z.object({ telefone: Telefone });
export type TelefoneEquipe = z.infer<typeof TelefoneEquipe>;

const MIN = 60_000;
// Brasília não tem horário de verão desde 2019: fuso fixo
const emBrasilia = (d: Date) => new Date(d.getTime() - 3 * 60 * MIN);

export function noHorario(r: RegrasSuporte['rotina'], agora: Date): boolean {
  const b = emBrasilia(agora);
  return r.dias.includes(b.getUTCDay()) && b.getUTCHours() >= r.inicio_h && b.getUTCHours() < r.fim_h;
}

export interface EstadoRotina {
  agora: Date;
  ultima: Date | null;
  /** Alguém clicou em "Rodar agora" (ou mudou a equipe) depois da última rodada. */
  pedido: Date | null;
}

/** null = pode rodar. O cron bate a cada 5 min e pergunta aqui. */
export function motivoParaPular(r: RegrasSuporte['rotina'], e: EstadoRotina): string | null {
  if (e.pedido && (!e.ultima || e.pedido > e.ultima)) return null;
  if (!r.ativa) return 'pausada em Regras';
  if (!noHorario(r, e.agora)) return 'fora do horário definido em Regras';
  // 2 min de folga: o cron não bate no segundo exato
  if (e.ultima && e.agora.getTime() - e.ultima.getTime() < (r.intervalo_min - 2) * MIN)
    return `ainda não deu o intervalo de ${r.intervalo_min} min`;
  return null;
}

/** Devia ter rodado e não rodou. Logo que o horário abre, ainda não é atraso. */
export function rotinaParada(r: RegrasSuporte['rotina'], agora: Date, ultima: Date | null): boolean {
  if (!ultima || !r.ativa || !noHorario(r, agora)) return false;
  const limite = Math.max(30, r.intervalo_min * 2 + 10) * MIN;
  const haPouco = new Date(agora.getTime() - limite);
  return ultima < haPouco && noHorario(r, haPouco);
}
