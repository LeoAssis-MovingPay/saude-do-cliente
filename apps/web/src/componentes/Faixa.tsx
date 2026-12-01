import type { Faixa } from '@saude/contracts';

const NOME: Record<Faixa, string> = { risco: 'Risco', atencao: 'Atenção', saudavel: 'Saudável' };

export function BadgeFaixa({ faixa }: { faixa: Faixa | null }) {
  if (!faixa) return <span className="badge neutro">Sem cálculo</span>;
  return <span className={`badge ${faixa}`}>{NOME[faixa]}</span>;
}

export function Tendencia({ valor }: { valor: number | null }) {
  if (valor == null) return null;
  const cor = valor < 0 ? 'var(--risco)' : valor > 0 ? '#067647' : 'var(--texto-3)';
  return (
    <span style={{ color: cor, fontWeight: 600 }}>
      {valor < 0 ? '↓' : valor > 0 ? '↑' : '='} {Math.abs(valor)}
    </span>
  );
}

export function corDoScore(score: number) {
  return score < 50 ? 'var(--risco)' : score < 75 ? 'var(--atencao)' : 'var(--saudavel)';
}
