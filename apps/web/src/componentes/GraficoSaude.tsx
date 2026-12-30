import type { PontoHistorico } from '../api/tipos';
import { corDoScore } from './Faixa';

export const PERIODOS = [
  { rotulo: '4 sem', dias: 28 },
  { rotulo: '12 sem', dias: 84 },
  { rotulo: '6 meses', dias: 182 },
  { rotulo: '12 meses', dias: 365 },
] as const;

/** Agrupa os pontos diários por semana (até 12 sem) ou por mês, pegando o último valor de cada período. */
function agrupar(pontos: PontoHistorico[], dias: number) {
  const porMes = dias > 84;
  const grupos = new Map<string, PontoHistorico>();
  for (const p of pontos) {
    const d = new Date(`${p.dia}T12:00:00`);
    const chave = porMes ? p.dia.slice(0, 7) : semana(d);
    grupos.set(chave, p);
  }
  return [...grupos.entries()].map(([chave, p]) => ({
    rotulo: porMes ? new Date(`${chave}-15`).toLocaleDateString('pt-BR', { month: 'short' }) : chave,
    score: p.score,
  }));
}

function semana(d: Date) {
  const inicio = new Date(d.getFullYear(), 0, 1);
  const n = Math.ceil(((d.getTime() - inicio.getTime()) / 86_400_000 + inicio.getDay() + 1) / 7);
  return `S${n}`;
}

interface Props {
  pontos: PontoHistorico[];
  dias: number;
  aoMudar: (dias: number) => void;
  titulo?: string;
}

export function GraficoSaude({ pontos, dias, aoMudar, titulo = 'Evolução da saúde' }: Props) {
  const barras = agrupar(pontos, dias);
  return (
    <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="linha entre">
        <h2>{titulo}</h2>
        <div className="segmentado" role="group" aria-label="Período do gráfico">
          {PERIODOS.map((p) => (
            <button key={p.dias} type="button" aria-pressed={p.dias === dias} onClick={() => aoMudar(p.dias)}>
              {p.rotulo}
            </button>
          ))}
        </div>
      </div>
      {barras.length === 0 ? (
        <p className="suave">Ainda não há histórico no período.</p>
      ) : (
        <div
          role="img"
          aria-label="Score por período"
          style={{
            position: 'relative',
            flex: '1 1 auto',
            minHeight: 190,
            display: 'flex',
            alignItems: 'flex-end',
            gap: 8,
            borderBottom: '1px solid var(--borda-forte)',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 'calc((100% - 22px) * 0.75)',
              borderTop: '1px dashed var(--verde-borda)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 'calc((100% - 22px) * 0.5)',
              borderTop: '1px dashed var(--amarelo-borda)',
            }}
          />
          {barras.map((b) => (
            <div
              key={b.rotulo}
              style={{
                flex: 1,
                alignSelf: 'stretch',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-end',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <span style={{ fontSize: 11, fontWeight: 600 }}>{b.score}</span>
              <div
                style={{
                  width: '100%',
                  maxWidth: 40,
                  height: `calc((100% - 22px) * ${b.score / 100})`,
                  flex: 'none',
                  background: corDoScore(b.score),
                  borderRadius: '5px 5px 0 0',
                }}
              />
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        {barras.map((b) => (
          <span
            key={b.rotulo}
            style={{ flex: 1, textAlign: 'center', fontSize: 11, color: 'var(--texto-3)' }}
          >
            {b.rotulo}
          </span>
        ))}
      </div>
    </section>
  );
}
