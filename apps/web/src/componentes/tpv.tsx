import type { ClassePrioridade, TpvEmpresa } from '../api/tipos';

/** 1_840_000_000 → "R$ 18,4 mi"; 60_000_000 → "R$ 600 mil"; null → "—". */
export function reais(centavos: number | null | undefined, casas = 1): string {
  if (centavos == null) return '—';
  const r = centavos / 100;
  const f = (v: number, d: number) =>
    v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  if (r >= 1e9) return `R$ ${f(r / 1e9, casas)} bi`;
  if (r >= 1e6) return `R$ ${f(r / 1e6, casas)} mi`;
  if (r >= 1e3) return `R$ ${f(r / 1e3, 0)} mil`;
  return `R$ ${f(r, 0)}`;
}

/** Rótulo curto do eixo: 25 mi, 500 mil, 0. */
export const eixoReais = (centavos: number) =>
  centavos === 0
    ? '0'
    : reais(centavos, (centavos / 1e8) % 1 ? (((centavos / 1e8) * 10) % 1 ? 2 : 1) : 0).replace('R$ ', '');

export const pct = (v: number | null | undefined) =>
  v == null
    ? '—'
    : `${v > 0 ? '↑' : v < 0 ? '↓' : '='} ${Math.abs(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/** Cor do nível: A mais forte, E mais clara (roxo, para não confundir com as faixas de saúde). */
const CORES_NIVEL = [
  ['#5b21b6', '#ffffff'],
  ['#7c3aed', '#ffffff'],
  ['#a78bfa', '#2e1065'],
  ['#ddd6fe', '#2e1065'],
  ['var(--superficie-3)', 'var(--texto-2)'],
  ['var(--superficie-3)', 'var(--texto-2)'],
  ['var(--superficie-3)', 'var(--texto-2)'],
  ['var(--superficie-3)', 'var(--texto-2)'],
];
export function corNivel(letra: string, letras: string[]): [string, string] {
  const i = Math.max(0, letras.indexOf(letra));
  return CORES_NIVEL[i] as [string, string];
}

export const CORES_PRIORIDADE: Record<ClassePrioridade, [string, string]> = {
  P1: ['var(--critico-solido)', '#ffffff'],
  P2: ['var(--vermelho-fundo)', 'var(--vermelho-texto)'],
  P3: ['var(--amarelo-fundo)', 'var(--amarelo-texto)'],
  P4: ['var(--azul-fundo)', 'var(--azul-texto)'],
  P5: ['var(--superficie-3)', 'var(--texto-2)'],
};

export const TEXTO_PRIORIDADE: Record<ClassePrioridade, string> = {
  P1: 'Atender primeiro: dono da conta age hoje',
  P2: 'Acompanhar de perto esta semana',
  P3: 'Fila normal com atenção',
  P4: 'Fila normal',
  P5: 'Sem urgência',
};

export function SeloPrioridade({ tpv, grande = false }: { tpv: TpvEmpresa | null; grande?: boolean }) {
  if (!tpv) return null;
  const { classe, valor } = tpv.prioridade;
  const [fundo, texto] = CORES_PRIORIDADE[classe];
  return (
    <span
      className={grande ? 'selo-prioridade grande' : 'selo-prioridade'}
      style={{ background: fundo, color: texto }}
      title={`Prioridade ${valor}: (100 − saúde) × peso ${tpv.peso.toLocaleString('pt-BR')} do nível de ${tpv.prioridadePor === 'uso' ? 'uso' : 'TPV'}`}
    >
      {grande ? (
        <>
          <small>Prioridade</small>
          <strong>{classe}</strong>
          <small>{TEXTO_PRIORIDADE[classe].split(':')[0]}</small>
        </>
      ) : (
        `${classe} · ${valor}`
      )}
    </span>
  );
}

export const nomeMes = (mes: string) => {
  const [a, m] = mes.split('-').map(Number) as [number, number];
  return new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
};
export const nomeMesLongo = (mes: string) => {
  const [a, m] = mes.split('-').map(Number) as [number, number];
  return new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
};
