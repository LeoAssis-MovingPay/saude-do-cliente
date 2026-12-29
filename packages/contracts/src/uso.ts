import { z } from 'zod';
import { ConfigTpv } from './tpv';

const Mes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'use YYYY-MM');
const Dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
const inteiro = z.number().int().nonnegative();
const idEmpresa = {
  customer_id: z
    .union([z.string(), z.number()])
    .transform((v) => String(v).replace(/^0+(?=\d)/, ''))
    .optional(),
  empresa_id: z.string().optional(),
};

/** Uso do sistema por empresa e mês. Reenviar um mês substitui só o que veio (transações ou URs). */
export const ItemUso = z
  .object({ ...idEmpresa, mes: Mes, transacoes: inteiro.optional(), urs: inteiro.optional() })
  .refine((i) => i.customer_id || i.empresa_id, 'informe customer_id ou empresa_id')
  .refine((i) => i.transacoes != null || i.urs != null, 'informe transacoes ou urs');
export type ItemUso = z.infer<typeof ItemUso>;
export const LoteUso = z.object({
  itens: z.array(ItemUso).min(1).max(10_000),
  fonte: z.string().max(40).default('grok'),
});
export type LoteUso = z.infer<typeof LoteUso>;

export const CredencialRegistradora = z.enum(['ok', 'recusada', 'sem_token']);
export type CredencialRegistradora = z.infer<typeof CredencialRegistradora>;

export const DiaRegistradora = z.object({
  dia: Dia,
  /** Parcelas do dia que precisam de UR e quantas têm. null = o MySQL não foi lido. */
  parcelas: inteiro.nullable().default(null),
  parcelas_com_ur: inteiro.nullable().default(null),
  /** URs novas enviadas no dia e quantas a registradora aceitou. */
  urs: inteiro,
  aceitas: inteiro,
  /** As mesmas URs por motivo ('aceita' ou o que parou) e bandeira. Sem isso, o dia fica só com os totais. */
  detalhe: z
    .array(z.object({ motivo: z.string().max(40), bandeira: z.string().max(12), urs: inteiro }))
    .max(400)
    .optional(),
});
export const MotivoRegistradora = z.object({
  codigo: z.string().max(40),
  urs: inteiro,
  desde: Dia,
});

/** Lojas com envio recusado, por motivo. Só contagem: nenhum documento de lojista sai do MongoDB. */
export const LojasRegistradora = z.object({
  codigo: z.string().max(40),
  lojas: inteiro,
  urs: inteiro,
  /** URs da loja mais atingida: mostra se é uma loja só ou o cliente inteiro. */
  maior: inteiro,
  /** Códigos HTTP que a registradora devolveu. */
  http: z.array(z.number().int()).max(20).default([]),
});
export type LojasRegistradora = z.infer<typeof LojasRegistradora>;

/** Retrato da registradora de cada empresa (uma linha por registradora). Substitui os dias que vierem. */
export const LoteRegistradora = z.object({
  itens: z
    .array(
      z
        .object({
          ...idEmpresa,
          registradora: z.string().trim().min(2).max(30),
          credencial: CredencialRegistradora.default('ok'),
          ultima_ur: z.string().datetime({ offset: true }).nullable().default(null),
          dias: z.array(DiaRegistradora).max(60),
          motivos: z.array(MotivoRegistradora).max(20).default([]),
          lojas: z.array(LojasRegistradora).max(20).default([]),
          /** customerReference do cliente na registradora: serve para achar as URs no banco. */
          referencia: z.string().trim().max(80).nullish(),
        })
        .refine((i) => i.customer_id || i.empresa_id, 'informe customer_id ou empresa_id'),
    )
    .min(1)
    .max(2000),
});
export type LoteRegistradora = z.infer<typeof LoteRegistradora>;

const LETRAS_USO = ['A', 'B', 'C', 'D', 'E'] as const;
export const NivelUsoRegra = z.object({
  letra: z.enum(LETRAS_USO),
  /** Índice de uso mínimo, de 0 a 100. */
  minimo: z.number().min(0).max(100),
  peso: z.number().positive().max(5),
});

/** Regras > Uso e prioridade. */
export const RegrasUso = z.object({
  /** Quem dá o peso da prioridade. É o uso; TPV fica como opção para voltar atrás. */
  prioridade_por: z.enum(['tpv', 'uso']).default('uso'),
  /** Parte das transações no índice, em %. O resto é das URs. */
  peso_transacoes: z.number().min(0).max(100).default(60),
  niveis: z
    .array(NivelUsoRegra)
    .length(5)
    .refine((ns) => ns.every((n, i) => n.letra === LETRAS_USO[i]), 'níveis de A a E, nesta ordem')
    .refine(
      (ns) => ns.every((n, i) => i === 0 || n.minimo < (ns[i - 1]?.minimo ?? 0)),
      'os mínimos precisam cair de A para E',
    )
    .refine((ns) => ns[4]?.minimo === 0, 'o nível E precisa ter mínimo 0')
    .default([
      { letra: 'A', minimo: 90, peso: 1.5 },
      { letra: 'B', minimo: 75, peso: 1.25 },
      { letra: 'C', minimo: 50, peso: 1 },
      { letra: 'D', minimo: 25, peso: 0.8 },
      { letra: 'E', minimo: 0, peso: 0.6 },
    ]),
});
export type RegrasUso = z.infer<typeof RegrasUso>;
export const REGRAS_USO_PADRAO: RegrasUso = RegrasUso.parse({});

/** O que está no banco pode ser de uma versão antiga: se não servir mais, vale o padrão. */
export function lerRegrasUso(v: unknown): RegrasUso {
  const r = RegrasUso.safeParse(v ?? {});
  return r.success ? r.data : REGRAS_USO_PADRAO;
}

export const ExcecaoUso = z.object({
  empresa_id: z.string(),
  letra: z.enum(LETRAS_USO),
  motivo: z.string().trim().min(3).max(500),
  valido_ate: Dia.nullable().optional(),
});
export type ExcecaoUso = z.infer<typeof ExcecaoUso>;

const n = z.number().min(0).max(1000);
const pct = z.number().min(0).max(100);
const mult = z.number().min(0).max(5);
const divisor = z.number().positive().max(1000);
const porGravidade = z.object({ altissima: n, alta: n, media: n, baixa: n });
const porPrioridade = z.object({ critica: n, alta: n, media: n, baixa: n });

/** Pesos do score de saúde, como a página Regras edita (o ConfigScore do motor, sem a versão). */
export const RegrasScore = z.object({
  faixas: z
    .object({ atencao: pct, saudavel: pct })
    .refine((f) => f.atencao < f.saudavel, 'Saudável precisa ser maior que Atenção'),
  ticketsAbertos: z.object({ porCritico: n, porAlto: n, maximo: pct }),
  volume: z.object({ inicio: n, passo: divisor, pontosPorPasso: n, maximo: pct }),
  atritos: z.object({
    pesos: porGravidade,
    diasAteZerar: z.object({ altissima: divisor, alta: divisor, media: divisor, baixa: divisor }),
    maximo: pct,
  }),
  dsmm: z.object({ pesos: porPrioridade, carenciaDias: porPrioridade, maximo: pct }),
  supParado: z.object({ diasLimite: n, porTicket: n, maximo: pct }),
  primeiraRespostaJira: z.object({ horasPorPonto: divisor, minimoTickets: n, maximo: pct }),
  entregas: z.object({ porEntrega: n, dias: n, maximo: pct }),
  elogios: z.object({ porElogio: n, dias: n, maximo: pct }),
  primeiraResposta: z.object({ minutosPorPonto: divisor, maximo: pct }),
  reaberturas: z.object({ porReabertura: n, maximo: pct }),
  ajusteManual: z.object({ maximo: pct }),
  quedaUso: z.object({ inicioPct: pct, pontos: n, pctPorPonto: divisor, maximo: pct }),
  registradora: z.object({
    carenciaDiasUteis: z.number().int().min(0).max(10),
    coberturaMinima: pct,
    pontosPorPctCobertura: n,
    maximoCobertura: pct,
    toleranciaParadasPct: pct,
    pontosPorPctParadas: n,
    maximoParadas: pct,
    toleranciaDiasSemUr: z.number().int().min(0).max(30),
    pontosPorDiaSemUr: n,
    maximoDiasSemUr: pct,
    paradasCriticoPct: pct,
    notaMaximaCritico: pct,
    descontoSaude: pct,
  }),
  pesoUso: z.object({
    niveis: z.object({ A: mult, B: mult, C: mult, D: mult, E: mult }),
    sinais: z.object({
      tickets_abertos: z.boolean(),
      sup_parado: z.boolean(),
      dsmm: z.boolean(),
      reaberturas: z.boolean(),
      primeira_resposta: z.boolean(),
      primeira_resposta_jira: z.boolean(),
      volume: z.boolean(),
      atritos: z.boolean(),
      queda_uso: z.boolean(),
      registradora: z.boolean(),
    }),
  }),
});
export type RegrasScore = z.infer<typeof RegrasScore>;

const Limites = ConfigTpv._def.schema.shape.limites.refine(
  (l) => l.p1 > l.p2 && l.p2 > l.p3 && l.p3 > l.p4,
  'os limites precisam cair de P1 para P4',
);

/** Salvar a página Regras: só os tópicos que mudaram. */
export const SalvarRegras = z
  .object({
    score: RegrasScore.optional(),
    uso: RegrasUso.optional(),
    /** Mínimo de P1 a P4. */
    limites: Limites.optional(),
  })
  .refine((r) => r.score || r.uso || r.limites, 'nada para salvar');
export type SalvarRegras = z.infer<typeof SalvarRegras>;

export const SimularUso = z.object({ uso: RegrasUso, limites: Limites });
export type SimularUso = z.infer<typeof SimularUso>;
