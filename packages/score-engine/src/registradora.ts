import type { ConfigRegistradora } from './tipos';

/**
 * Nota da registradora de uma empresa. Uma UR junta as parcelas da mesma loja, data de pagamento, bandeira e
 * forma: por isso a conta é "parcelas com UR", nunca "número de parcelas = número de URs".
 */
export interface DiaDaRegistradora {
  /** YYYY-MM-DD */
  dia: string;
  parcelas: number | null;
  parcelasComUr: number | null;
  urs: number;
  aceitas: number;
}
export interface DadosRegistradora {
  dias: DiaDaRegistradora[];
  credencial: 'ok' | 'recusada' | 'sem_token';
}
export type SituacaoRegistradora = 'critico' | 'atencao' | 'em_dia' | 'sem_dados';
export interface ResultadoRegistradora {
  nota: number | null;
  situacao: SituacaoRegistradora;
  /** Por que é crítico, em uma frase; null = não é. */
  critico: string | null;
  partes: { texto: string; pontos: number }[];
  parcelas: number | null;
  parcelasComUr: number | null;
  coberturaPct: number | null;
  urs: number;
  paradas: number;
  paradasPct: number | null;
  diasSemUr: number;
}

/** Com menos URs que isso, a % de paradas sozinha não vira caso crítico. */
const MINIMO_URS = 10;
const JANELA_DIAS = 21;

const diaSemana = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const somarDias = (d: string, n: number) =>
  new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const ehDiaUtil = (d: string) => diaSemana(d) > 0 && diaSemana(d) < 6;

/** O dia que está `n` dias úteis antes de `hoje`. */
export function diasUteisAntes(hoje: string, n: number): string {
  let d = hoje;
  for (let falta = n; falta > 0; ) {
    d = somarDias(d, -1);
    if (ehDiaUtil(d)) falta--;
  }
  return d;
}

/** Os dias que contam na nota: a carência fica de fora porque a UR ainda pode estar a caminho. */
export const janelaRegistradora = (hoje: string, carenciaDiasUteis: number) => ({
  inicio: somarDias(hoje, -JANELA_DIAS),
  limite: diasUteisAntes(hoje, carenciaDiasUteis),
});

export function avaliarRegistradora(
  d: DadosRegistradora,
  hoje: string,
  c: ConfigRegistradora,
  faixas: { atencao: number; saudavel: number },
): ResultadoRegistradora {
  const { inicio, limite } = janelaRegistradora(hoje, c.carenciaDiasUteis);
  const dias = d.dias
    .filter((x) => x.dia <= limite && x.dia >= inicio)
    .sort((a, b) => b.dia.localeCompare(a.dia));
  const comParcelas = dias.filter((x) => x.parcelas != null && x.parcelasComUr != null);
  const soma = (xs: DiaDaRegistradora[], f: (x: DiaDaRegistradora) => number) =>
    xs.reduce((s, x) => s + f(x), 0);
  const parcelas = comParcelas.length ? soma(comParcelas, (x) => x.parcelas as number) : null;
  const parcelasComUr = comParcelas.length ? soma(comParcelas, (x) => x.parcelasComUr as number) : null;
  const urs = soma(dias, (x) => x.urs);
  const paradas = soma(dias, (x) => Math.max(0, x.urs - x.aceitas));
  const coberturaPct = parcelas ? ((parcelasComUr as number) / parcelas) * 100 : null;
  const paradasPct = urs ? (paradas / urs) * 100 : null;
  let diasSemUr = 0;
  for (const x of dias.filter((y) => ehDiaUtil(y.dia))) {
    if (x.urs > 0 || !x.parcelas) break; // sem venda no dia (ou sem saber), não dá para cobrar UR
    diasSemUr++;
  }

  const partes: { texto: string; pontos: number }[] = [];
  const tirar = (texto: string, pontos: number, maximo: number) => {
    const p = Math.round(Math.min(maximo, Math.max(0, pontos)));
    partes.push({ texto, pontos: p });
    return p;
  };
  const f = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  let nota = 100;
  if (coberturaPct != null)
    nota -= tirar(
      `${f(100 - coberturaPct)}% das parcelas sem UR`,
      (c.coberturaMinima - coberturaPct) * c.pontosPorPctCobertura,
      c.maximoCobertura,
    );
  if (paradasPct != null)
    nota -= tirar(
      `${f(paradasPct)}% das URs paradas`,
      (paradasPct - c.toleranciaParadasPct) * c.pontosPorPctParadas,
      c.maximoParadas,
    );
  if (diasSemUr > 0)
    nota -= tirar(
      `${diasSemUr} ${diasSemUr === 1 ? 'dia útil' : 'dias úteis'} vendendo sem UR nova`,
      (diasSemUr - c.toleranciaDiasSemUr) * c.pontosPorDiaSemUr,
      c.maximoDiasSemUr,
    );

  const critico =
    d.credencial === 'recusada'
      ? 'A registradora está recusando a credencial deste cliente'
      : d.credencial === 'sem_token'
        ? 'Cliente sem token ativo na registradora'
        : diasSemUr > c.toleranciaDiasSemUr
          ? `Vende, mas não gera UR há ${diasSemUr} dias úteis`
          : paradasPct != null && urs >= MINIMO_URS && paradasPct >= c.paradasCriticoPct
            ? `${Math.round(paradasPct)}% das URs não chegam à registradora`
            : null;
  if (coberturaPct == null && paradasPct == null && !critico)
    return {
      nota: null,
      situacao: 'sem_dados',
      critico: null,
      partes,
      parcelas,
      parcelasComUr,
      coberturaPct,
      urs,
      paradas,
      paradasPct,
      diasSemUr,
    };
  if (critico) nota = Math.min(nota, c.notaMaximaCritico);
  nota = Math.max(0, nota);
  // um quarto do limite crítico (20% no padrão) já pede atenção, mesmo com o resto da nota bom
  const muitasParadas = paradasPct != null && urs >= MINIMO_URS && paradasPct >= c.paradasCriticoPct / 4;
  const situacao =
    critico || nota < faixas.atencao
      ? 'critico'
      : nota < faixas.saudavel || muitasParadas
        ? 'atencao'
        : 'em_dia';
  return {
    nota,
    situacao,
    critico,
    partes,
    parcelas,
    parcelasComUr,
    coberturaPct,
    urs,
    paradas,
    paradasPct,
    diasSemUr,
  };
}
