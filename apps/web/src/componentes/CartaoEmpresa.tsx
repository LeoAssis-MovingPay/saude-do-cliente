import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { EmpresaLista } from '../api/tipos';
import { BadgeFaixa, Tendencia, corDoScore } from './Faixa';
import { duracao } from './formato';
import { nomeMotivo } from './motivos';
import { SeloPrioridade, nomeMes, pct, reais } from './tpv';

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
export function CartaoEmpresa({
  e,
  selecao,
  extra,
}: {
  e: EmpresaLista;
  /** Modo seleção (ocultar): o clique marca o card em vez de abrir a empresa. */
  selecao?: { marcado: boolean; alternar: () => void };
  /** Linha a mais no fim do card (ex.: o motivo de estar oculta). */
  extra?: ReactNode;
}) {
  const faixa = e.score == null ? 'sem_dados' : (e.faixa ?? 'sem_dados');
  const classe = `cartao cartao-empresa faixa-${faixa}${selecao?.marcado ? ' marcado' : ''}`;
  if (selecao)
    return (
      <button type="button" className={classe} aria-pressed={selecao.marcado} onClick={selecao.alternar}>
        <span className="marca-selecao" aria-hidden="true">
          {selecao.marcado ? '✓' : ''}
        </span>
        <Conteudo e={e} />
        {extra}
      </button>
    );
  return (
    <Link to={`/empresas/${e.id}`} className={classe}>
      <Conteudo e={e} />
      {extra}
    </Link>
  );
}

function Conteudo({ e }: { e: EmpresaLista }) {
  return (
    <>
      <div className="linha entre" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <div style={{ minWidth: 0 }}>
          <div className="cartao-empresa-nome">{e.nome}</div>
          <div className="suave" style={{ fontSize: 12 }}>
            {e.usuarios} {e.usuarios === 1 ? 'usuário' : 'usuários'}
          </div>
        </div>
        {e.tpv ? <SeloPrioridade tpv={e.tpv} /> : <BadgeFaixa faixa={e.faixa} />}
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
          {e.tpv && <BadgeFaixa faixa={e.faixa} />}
        </div>
        <Semanas semanas={e.semanas ?? Array(8).fill(null)} />
      </div>

      {e.tpv?.atual != null && (
        <div className="tpv-faixa">
          <span>
            <small>
              TPV {nomeMes(e.tpv.mes)}
              {e.tpv.nivel ? ` · nível ${e.tpv.nivel.letra}` : ''}
              {e.tpv.excecao ? ' (fixo)' : ''}
            </small>
            <strong>{reais(e.tpv.atual)}</strong>
          </span>
          <span
            style={{
              fontSize: 13,
              fontWeight: 700,
              ...(e.tpv.alertaQueda
                ? { background: 'var(--critico-solido)', color: '#fff', borderRadius: 6, padding: '2px 8px' }
                : {
                    color:
                      (e.tpv.variacaoPct ?? 0) < 0
                        ? 'var(--risco)'
                        : (e.tpv.variacaoPct ?? 0) > 0
                          ? 'var(--verde-texto)'
                          : 'var(--texto-3)',
                  }),
            }}
            title={
              e.tpv.alertaQueda
                ? 'Queda forte contra a média dos 3 meses anteriores'
                : 'Contra o mês anterior'
            }
          >
            {pct(e.tpv.alertaQueda ? e.tpv.vsMediaPct : e.tpv.variacaoPct)}
          </span>
        </div>
      )}

      <div className="cartao-empresa-numeros">
        <div>
          <strong>{e.msgs_7d}</strong>
          <span>msgs 7d</span>
        </div>
        <div>
          <strong style={{ color: e.tickets_abertos > 0 ? 'var(--amarelo-texto)' : undefined }}>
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
    </>
  );
}
