/**
 * TPV e prioridade. O TPV (quanto o cliente movimenta no console) NÃO entra no score de saúde:
 * define o nível da empresa, o nível dá um peso, e o peso decide a ordem de quem atender primeiro.
 *
 *   prioridade = (100 − saúde) × peso do nível, até 100  →  P1 a P5
 *
 * Valores em centavos. Meses no formato YYYY-MM.
 */

export interface NivelTpv {
  /** A, B, C… do maior para o menor. */
  letra: string;
  nome: string;
  /** TPV mínimo no mês para entrar no nível, em centavos. */
  minimoCentavos: number;
  peso: number;
}

export type JanelaTpv = 'mes_fechado' | 'media_3m';

export interface ConfigPrioridade {
  janela: JanelaTpv;
  /** Queda do mês contra a média dos 3 meses anteriores que acende o alerta (ex.: 30 = −30%). */
  alertaQuedaPct: number;
  /** Mínimo de prioridade para P1, P2, P3 e P4; abaixo de p4 é P5. */
  limites: { p1: number; p2: number; p3: number; p4: number };
  /**
   * Empresa sem score (sem dados de saúde) entra com esta "falta de saúde", só para a ordem.
   * Baixa de propósito: "não sabemos" não pode virar P1 só porque a empresa movimenta muito.
   */
  faltaSemDados: number;
  /** Peso de quem ainda não tem TPV informado. */
  pesoSemTpv: number;
}

const MI = 100_000_000; // R$ 1 milhão em centavos

export const NIVEIS_PADRAO: NivelTpv[] = [
  { letra: 'A', nome: 'Estratégico', minimoCentavos: 10 * MI, peso: 1.5 },
  { letra: 'B', nome: 'Grande', minimoCentavos: 3 * MI, peso: 1.25 },
  { letra: 'C', nome: 'Médio', minimoCentavos: 1 * MI, peso: 1 },
  { letra: 'D', nome: 'Pequeno', minimoCentavos: 0.2 * MI, peso: 0.8 },
  { letra: 'E', nome: 'Inicial', minimoCentavos: 0, peso: 0.6 },
];

export const PRIORIDADE_PADRAO: ConfigPrioridade = {
  janela: 'mes_fechado',
  alertaQuedaPct: 30,
  limites: { p1: 70, p2: 50, p3: 30, p4: 15 },
  faltaSemDados: 25,
  pesoSemTpv: 1,
};

export type ClassePrioridade = 'P1' | 'P2' | 'P3' | 'P4' | 'P5';

/** Último mês fechado em relação a `hoje` (YYYY-MM). Em dezembro, novembro. */
export function ultimoMesFechado(hoje: Date): string {
  const d = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}

/** Soma (ou subtrai) meses de um YYYY-MM. */
export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Do maior mínimo para o menor: o primeiro cujo mínimo o TPV alcança. */
export function nivelDoTpv(centavos: number | null, niveis: readonly NivelTpv[]): NivelTpv | null {
  if (centavos == null) return null;
  const ordenados = [...niveis].sort((a, b) => b.minimoCentavos - a.minimoCentavos);
  return ordenados.find((n) => centavos >= n.minimoCentavos) ?? ordenados[ordenados.length - 1] ?? null;
}

export function classeDaPrioridade(valor: number, c: ConfigPrioridade = PRIORIDADE_PADRAO): ClassePrioridade {
  if (valor >= c.limites.p1) return 'P1';
  if (valor >= c.limites.p2) return 'P2';
  if (valor >= c.limites.p3) return 'P3';
  if (valor >= c.limites.p4) return 'P4';
  return 'P5';
}

/** (100 − saúde) × peso, arredondado, entre 0 e 100. Sem score: usa `faltaSemDados`. */
export function calcularPrioridade(
  score: number | null,
  peso: number,
  c: ConfigPrioridade = PRIORIDADE_PADRAO,
): { falta: number; valor: number; classe: ClassePrioridade } {
  const falta = score == null ? c.faltaSemDados : 100 - score;
  const valor = Math.max(0, Math.min(100, Math.round(falta * peso)));
  return { falta, valor, classe: classeDaPrioridade(valor, c) };
}

export interface ResumoTpv {
  /** Mês de referência (último fechado). */
  mes: string;
  /** TPV do mês de referência; null se não veio. */
  atual: number | null;
  /** Mês anterior ao de referência. */
  anterior: number | null;
  /** Média dos 3 meses ANTES do de referência (base do alerta de queda). */
  mediaAnterior3: number | null;
  /** Média dos 3 meses até o de referência (janela media_3m). */
  media3: number | null;
  /** Valor que define o nível, conforme a janela. */
  referencia: number | null;
  /** Variação do mês contra o anterior, em %. */
  variacaoPct: number | null;
  /** Variação do mês contra a média dos 3 anteriores, em %. */
  vsMediaPct: number | null;
  alertaQueda: boolean;
}

const media = (xs: (number | undefined)[]) => {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};
const pct = (a: number | null, b: number | null) =>
  a == null || !b ? null : Math.round(((a - b) / b) * 1000) / 10;

/** Números de TPV de uma empresa a partir dos meses que chegaram (mes → centavos). */
export function resumirTpv(
  meses: ReadonlyMap<string, number>,
  mesRef: string,
  c: ConfigPrioridade = PRIORIDADE_PADRAO,
): ResumoTpv {
  const v = (n: number) => meses.get(somarMeses(mesRef, n));
  const atual = v(0) ?? null;
  const anterior = v(-1) ?? null;
  const mediaAnterior3 = media([v(-1), v(-2), v(-3)]);
  const media3 = media([v(0), v(-1), v(-2)]);
  const vsMediaPct = pct(atual, mediaAnterior3);
  return {
    mes: mesRef,
    atual,
    anterior,
    mediaAnterior3,
    media3,
    referencia: c.janela === 'media_3m' ? media3 : atual,
    variacaoPct: pct(atual, anterior),
    vsMediaPct,
    alertaQueda: vsMediaPct != null && vsMediaPct <= -c.alertaQuedaPct,
  };
}
