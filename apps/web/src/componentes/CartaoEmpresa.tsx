import { Link } from 'react-router-dom';
import type { EmpresaLista } from '../api/tipos';
import { BadgeFaixa, Tendencia, corDoScore } from './Faixa';
import { duracao } from './formato';
import { nomeMotivo } from './motivos';

/** Barras das últimas 8 semanas: altura = score, cor = faixa. Semana sem cálculo fica cinza baixinha. */
function Semanas({ semanas }: { semanas: (number | null)[] }) {
  return (
    <div
      className="semanas"
      role="img"
      aria-label={`Score das últimas 8 semanas: ${semanas.map((s) => s ?? 'sem cálculo').join(', ')}`}
    >
      {semanas
        .map((s, i) => ({ s, k: `semana-${i}` }))
        .map(({ s, k }) => (
          <span
            key={k}
            title={s == null ? 'sem cálculo nesta semana' : `score ${s}`}
            style={{
              height: s == null ? '15%' : `${35 + s * 0.65}%`,
              background: s == null ? 'var(--borda)' : corDoScore(s),
            }}
          />
        ))}
    </div>
  );
}

/** Card da empresa como no protótipo: score, tendência, 8 semanas, números da semana e motivo. */
export function CartaoEmpresa({ e }: { e: EmpresaLista }) {
  const faixa = e.score == null ? 'sem_dados' : (e.faixa ?? 'sem_dados');
  return (
    <Link to={`/empresas/${e.id}`} className={`cartao cartao-empresa faixa-${faixa}`}>
      <div className="linha entre" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <div style={{ minWidth: 0 }}>
          <div className="cartao-empresa-nome">{e.nome}</div>
          <div className="suave" style={{ fontSize: 12 }}>
            Resp.: {e.responsavel ?? '—'} · {e.usuarios} usuários
          </div>
        </div>
        <BadgeFaixa faixa={e.faixa} />
      </div>

      <div className="linha entre" style={{ alignItems: 'flex-end', flexWrap: 'nowrap' }}>
        <div className="linha" style={{ gap: 8, alignItems: 'baseline' }}>
          <span
            className="cartao-empresa-score"
            style={{ color: e.score == null ? 'var(--texto-3)' : undefined }}
          >
            {e.score ?? '—'}
          </span>
          {e.score !== null && <Tendencia valor={e.tendencia_7d} />}
        </div>
        <Semanas semanas={e.semanas ?? Array(8).fill(null)} />
      </div>

      <div className="cartao-empresa-numeros">
        <div>
          <strong>{e.msgs_7d}</strong>
          <span>msgs 7d</span>
        </div>
        <div>
          <strong style={{ color: e.tickets_abertos > 0 ? 'var(--atencao)' : undefined }}>
            {e.tickets_abertos}
          </strong>
          <span>tickets abertos</span>
        </div>
        <div>
          <strong>{duracao(e.primeira_resposta_seg)}</strong>
          <span>1ª resposta</span>
        </div>
      </div>

      <div className="cartao-empresa-motivo">
        Motivo principal: <strong>{e.motivo_principal ? nomeMotivo(e.motivo_principal) : '—'}</strong>
      </div>
    </Link>
  );
}
