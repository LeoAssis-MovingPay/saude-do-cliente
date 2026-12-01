import type { Faixa, Gravidade } from '@saude/contracts';

export type PrioridadeTicket = 'critica' | 'alta' | 'media' | 'baixa';

/**
 * Tudo o que o motor precisa saber de uma entidade (empresa ou usuário) para calcular o score.
 * Montado pelo worker a partir de `metricas_diarias`, tickets abertos e atritos — nunca de eventos brutos.
 */
export interface SinaisSaude {
  /** Momento do cálculo. Atritos perdem peso em relação a ele. */
  referencia: Date;
  ticketsAbertos: { chave: string; prioridade: PrioridadeTicket }[];
  /** Tickets reabertos nos últimos 30 dias. */
  reaberturas30d: number;
  /** Interações (mensagens do cliente + tickets abertos) nos últimos 30 dias e a média de 30 dias da base de 12 semanas. */
  volume: { atual: number; mediaBase: number | null };
  /** Média de 1ª resposta da entidade e média geral de todos os clientes, em segundos. */
  primeiraResposta: { mediaSeg: number | null; mediaGeralSeg: number | null };
  atritos: { id: string; titulo: string; gravidade: Gravidade; ocorridoEm: Date; resolvido: boolean }[];
  dsmmsAbertos: string[];
  /** Ajuste do responsável pela conta, de -5 a +5. Negativo = piora. */
  ajusteManual: { valor: number; nota: string } | null;
}

/** Pesos e limites. Valores padrão em `config-padrao.ts`; a versão ativa fica no banco. */
export interface ConfigScore {
  versao: string;
  faixas: { atencao: number; saudavel: number };
  ticketsAbertos: { porCritico: number; porAlto: number; maximo: number };
  volume: { inicio: number; passo: number; pontosPorPasso: number; maximo: number };
  atritos: {
    pesos: Record<Gravidade, number>;
    diasAteZerar: Record<Gravidade, number>;
    maximo: number;
  };
  dsmm: { porDsmm: number; maximo: number };
  primeiraResposta: { minutosPorPonto: number; maximo: number };
  reaberturas: { porReabertura: number; maximo: number };
  ajusteManual: { maximo: number };
}

/** Resultado de uma regra. `pontos` > 0 tira pontos; < 0 devolve (só o ajuste manual). */
export interface ResultadoRegra {
  pontos: number;
  texto: string;
}

export interface RegraSaude {
  /** Identificador estável: vai para o banco em cada componente do snapshot. */
  id: string;
  fonte: 'Jira' | 'WhatsApp' | 'WhatsApp + Jira' | 'Manual';
  maximo(config: ConfigScore): number;
  avaliar(sinais: SinaisSaude, config: ConfigScore): ResultadoRegra | null;
}

export interface ComponenteCalculado {
  regra: string;
  fonte: RegraSaude['fonte'];
  texto: string;
  pontos: number;
  maximo: number;
}

export interface ResultadoSaude {
  score: number;
  faixa: Faixa;
  componentes: ComponenteCalculado[];
  versaoRegras: string;
}
