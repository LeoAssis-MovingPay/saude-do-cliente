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
  /**
   * SUP (suporte) em andamento: status aberto, sem esperar cliente nem DSMM, que não seja pedido.
   * `dias` = há quantos dias foi aberto.
   */
  supParados: { chave: string; dias: number }[];
  /** 1ª resposta média dos SUP da entidade nos últimos 30 dias e a da carteira, em segundos. */
  primeiraRespostaJira: { mediaSeg: number | null; n: number; mediaGeralSeg: number | null };
  /**
   * DSMM de bug abertos que afetam a entidade (pelo SUP dela ou direto). `grupo` junta DSMMs ligados entre si
   * (a mesma falha conta uma vez só, pela maior prioridade).
   */
  dsmmBugs: { chave: string; prioridade: PrioridadeTicket; diasAberto: number; grupo: string }[];
  /** Pedidos do cliente (Melhoria, Feature, Nova função) entregues. Um por grupo de tickets ligados. */
  entregas: { chave: string; resolvidoEm: Date }[];
  /** Elogios do cliente (lançados à mão). Na empresa entram os de todos os usuários dela. */
  elogios: { ocorridoEm: Date }[];
  /** Ajuste do responsável pela conta, de -5 a +5. Negativo = piora. */
  ajusteManual: { valor: number; nota: string } | null;
  /** Uso do sistema no último mês fechado contra a média dos 3 anteriores da própria empresa, em % (negativo = caiu). Só empresa. */
  variacaoUso?: { pct: number; medianaCarteira: number } | null;
  /** Registradora em caso crítico (ver `registradora.ts`). Só empresa. */
  registradoraCritica?: { motivo: string } | null;
  /** Nível de uso (A a E) do cliente. Sem dado, os sinais pesam o normal. No usuário, é o da empresa dele. */
  nivelUso?: LetraUso | null;
}

export type LetraUso = 'A' | 'B' | 'C' | 'D' | 'E';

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
  /** Bug DSMM aberto: peso por prioridade, só depois da carência (dias). */
  dsmm: {
    pesos: Record<PrioridadeTicket, number>;
    carenciaDias: Record<PrioridadeTicket, number>;
    maximo: number;
  };
  supParado: { diasLimite: number; porTicket: number; maximo: number };
  primeiraRespostaJira: { horasPorPonto: number; minimoTickets: number; maximo: number };
  /** Pedido entregue: devolve pontos (bônus) por `dias`. */
  entregas: { porEntrega: number; dias: number; maximo: number };
  /** Elogio do cliente: devolve pontos por `dias`. */
  elogios: { porElogio: number; dias: number; maximo: number };
  primeiraResposta: { minutosPorPonto: number; maximo: number };
  reaberturas: { porReabertura: number; maximo: number };
  ajusteManual: { maximo: number };
  /** Queda de uso, já descontada a variação típica da carteira. */
  quedaUso: { inicioPct: number; pontos: number; pctPorPonto: number; maximo: number };
  registradora: ConfigRegistradora;
  /** O mesmo problema pesa mais em quem mais usa o sistema. */
  pesoUso: {
    /** Por quanto os pontos são multiplicados em cada nível. 1 = não muda. */
    niveis: Record<LetraUso, number>;
    /** Em quais sinais vale (o id da regra). O limite de cada sinal continua o mesmo. */
    sinais: Record<SinalComPeso, boolean>;
  };
}

/** Sinais que podem pesar conforme o uso. Bônus e ajuste manual ficam de fora: são decisão de gente. */
export type SinalComPeso =
  | 'tickets_abertos'
  | 'sup_parado'
  | 'dsmm'
  | 'reaberturas'
  | 'primeira_resposta'
  | 'primeira_resposta_jira'
  | 'volume'
  | 'atritos'
  | 'queda_uso'
  | 'registradora';

/** Nota da registradora (0 a 100) e quando ela vira caso crítico. */
export interface ConfigRegistradora {
  /** Dias úteis até cobrar a UR de uma venda (a CERC não recebe no fim de semana). */
  carenciaDiasUteis: number;
  coberturaMinima: number;
  pontosPorPctCobertura: number;
  maximoCobertura: number;
  toleranciaParadasPct: number;
  pontosPorPctParadas: number;
  maximoParadas: number;
  toleranciaDiasSemUr: number;
  pontosPorDiaSemUr: number;
  maximoDiasSemUr: number;
  paradasCriticoPct: number;
  notaMaximaCritico: number;
  /** Quanto o caso crítico tira da saúde geral. */
  descontoSaude: number;
}

/** Resultado de uma regra. `pontos` > 0 tira pontos; < 0 devolve (só o ajuste manual). */
export interface ResultadoRegra {
  pontos: number;
  texto: string;
}

export interface RegraSaude {
  /** Identificador estável: vai para o banco em cada componente do snapshot. */
  id: string;
  fonte: 'Jira' | 'WhatsApp' | 'WhatsApp + Jira' | 'Manual' | 'Console' | 'Registradora';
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
