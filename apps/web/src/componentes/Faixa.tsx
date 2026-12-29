import type { FaixaSaude as Faixa } from '@saude/contracts';

const NOME: Record<Faixa, string> = {
  risco: 'Risco',
  atencao: 'Atenção',
  saudavel: 'Saudável',
  sem_dados: 'Sem dados',
};

export function BadgeFaixa({ faixa }: { faixa: Faixa | null }) {
  if (!faixa || faixa === 'sem_dados')
    return (
      <span className="badge neutro" title="Nenhuma mensagem, ticket ou atrito para medir">
        Sem dados
      </span>
    );
  return <span className={`badge ${faixa}`}>{NOME[faixa]}</span>;
}

/** Mudança do score em 7 dias: some quando não mudou; seta verde para cima, vermelha para baixo. */
export function Tendencia({ valor }: { valor: number | null }) {
  if (!valor) return null;
  const subiu = valor > 0;
  return (
    <span
      style={{ color: subiu ? 'var(--verde-texto)' : 'var(--risco)', fontWeight: 700, whiteSpace: 'nowrap' }}
      title={`${subiu ? 'Subiu' : 'Caiu'} ${Math.abs(valor)} pontos em 7 dias`}
    >
      {subiu ? '↑' : '↓'}
      {Math.abs(valor)}
    </span>
  );
}

export function corDoScore(score: number) {
  return score < 50 ? 'var(--risco)' : score < 75 ? 'var(--atencao)' : 'var(--saudavel)';
}
