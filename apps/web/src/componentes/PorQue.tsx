import { Link } from 'react-router-dom';
import type { SaudeAtual } from '../api/tipos';

/** "Por que está em N": cada componente do score com a barra do quanto já pesa perto do limite. */
export function PorQue({ saude }: { saude: SaudeAtual }) {
  if (saude.score === null)
    return (
      <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h2>Sem dados para medir</h2>
        <p className="suave" style={{ margin: 0 }}>
          Nenhuma mensagem de WhatsApp, ticket do Jira, atrito ou ajuste nos últimos 4 meses. O score aparece
          assim que o primeiro sinal chegar.
        </p>
      </section>
    );
  return (
    <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="linha entre">
        <h2>Por que está em {saude.score}</h2>
        <Link to="/sobre" style={{ fontSize: 13 }}>
          Como é calculado
        </Link>
      </div>
      <div className="linha entre suave">
        <span>Ponto de partida</span>
        <strong style={{ color: 'var(--texto)' }}>100</strong>
      </div>
      {saude.componentes.length === 0 && <p className="suave">Nenhum sinal negativo.</p>}
      {saude.componentes.map((c) => (
        <div
          key={c.regra}
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 110px 44px',
            gap: 12,
            alignItems: 'center',
            padding: '6px 0',
            borderTop: '1px solid var(--borda)',
          }}
        >
          <span>
            <div>{c.texto}</div>
            <div className="suave" style={{ fontSize: 12 }}>
              {c.fonte} · máx. {c.pontos < 0 ? '+' : '−'}
              {c.maximo}
            </div>
          </span>
          <span
            style={{
              height: 6,
              background: 'var(--superficie-3)',
              borderRadius: 3,
              display: 'flex',
              justifyContent: 'flex-end',
            }}
          >
            <span
              style={{
                width: `${Math.min(100, (Math.abs(c.pontos) / c.maximo) * 100)}%`,
                background: c.pontos < 0 ? '#12b76a' : '#d92d20',
                borderRadius: 3,
              }}
            />
          </span>
          <strong style={{ color: c.pontos < 0 ? 'var(--verde-texto)' : 'var(--risco)', textAlign: 'right' }}>
            {c.pontos < 0 ? `+${-c.pontos}` : `−${c.pontos}`}
          </strong>
        </div>
      ))}
      <div className="linha entre" style={{ paddingTop: 6 }}>
        <strong>Score atual</strong>
        <strong>{saude.score}</strong>
      </div>
    </section>
  );
}
