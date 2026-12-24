import { somarMeses } from './prioridade';

/**
 * Índice de uso (0 a 100): a posição do cliente na carteira por transações e por URs do mês.
 * As URs só podem somar: usar pouco a registradora nunca deixa o cliente pior do que não usar.
 */
export interface EntradaUso {
  id: string;
  transacoes: number | null;
  urs: number | null;
}

/** Quantos % dos outros clientes ficam abaixo deste valor. */
export function posicaoNaCarteira(v: number, valores: readonly number[]): number {
  if (valores.length < 2) return 100;
  return (valores.filter((x) => x < v).length / (valores.length - 1)) * 100;
}

export function indicesDeUso(entradas: readonly EntradaUso[], pesoTransacoes: number): Map<string, number> {
  const txs = entradas.map((e) => e.transacoes).filter((x): x is number => x != null);
  const urs = entradas.map((e) => e.urs).filter((x): x is number => x != null && x > 0);
  const p = pesoTransacoes / 100;
  const r = new Map<string, number>();
  for (const e of entradas) {
    const tx = e.transacoes == null ? null : posicaoNaCarteira(e.transacoes, txs);
    const ur = e.urs ? posicaoNaCarteira(e.urs, urs) : null;
    if (tx == null && ur == null) continue; // sem nenhum dado: peso neutro
    r.set(
      e.id,
      Math.round(tx == null ? (ur as number) : ur == null ? tx : Math.max(tx, tx * p + ur * (1 - p))),
    );
  }
  return r;
}

export function nivelDeUso<T extends { minimo: number }>(
  indice: number | undefined,
  niveis: readonly T[],
): T | null {
  if (indice === undefined) return null;
  return niveis.find((n) => indice >= n.minimo) ?? niveis[niveis.length - 1] ?? null;
}

/** Mês contra a média dos 3 anteriores, em %. Sem os 4 meses (cliente novo), não compara. */
export function variacaoDeUso(meses: ReadonlyMap<string, number>, mesRef: string): number | null {
  const atual = meses.get(mesRef);
  const antes = [1, 2, 3].map((k) => meses.get(somarMeses(mesRef, -k)));
  if (atual === undefined || antes.some((x) => !x)) return null;
  const media = (antes as number[]).reduce((s, x) => s + x, 0) / 3;
  return ((atual - media) / media) * 100;
}

/** Variação típica da carteira. Mediana, e não soma: clientes novos crescem muito e puxariam a soma. */
export function mediana(xs: readonly number[]): number {
  if (!xs.length) return 0;
  const o = [...xs].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? (o[m] as number) : ((o[m - 1] as number) + (o[m] as number)) / 2;
}
