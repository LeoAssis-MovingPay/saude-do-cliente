import { Link } from 'react-router-dom';
import type { DetalheEmpresa } from '../api/tipos';
import { CORES_PRIORIDADE, TEXTO_PRIORIDADE, nomeMes, nomeMesLongo, pct, reais } from './tpv';

type Tpv = NonNullable<DetalheEmpresa['tpv']>;
const fmtPeso = (p: number) => p.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

/** Card do TPV (números, 12 meses, alerta) e o "por que é Px". Na página da empresa. */
export function SecaoTpv({ tpv, score }: { tpv: Tpv; score: number | null }) {
  const max = Math.max(1, ...tpv.serie.map((s) => s.centavos ?? 0));
  const { classe, valor, falta } = tpv.prioridade;
  const [fundo, texto] = CORES_PRIORIDADE[classe];
  const semTpv = tpv.atual == null;

  return (
    <section className="grade" style={{ ['--min' as string]: '420px' }}>
      <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <h2 style={{ margin: 0 }}>TPV no console</h2>
          <span className="suave" style={{ fontSize: 12 }}>
            Quanto a empresa movimenta no mês · último mês fechado: {nomeMesLongo(tpv.mes)}
          </span>
        </div>
        {semTpv ? (
          <p className="suave" style={{ margin: 0 }}>
            Ainda sem TPV de {nomeMesLongo(tpv.mes)}. Enquanto não chegar, a prioridade usa peso neutro (
            {fmtPeso(tpv.peso)}).
          </p>
        ) : (
          <>
            <div className="tpv-numeros">
              <div>
                <span style={{ color: '#5b21b6' }}>{nomeMesLongo(tpv.mes)}</span>
                <strong style={{ color: '#2e1065' }}>{reais(tpv.atual)}</strong>
                <span
                  style={{
                    fontWeight: 600,
                    color:
                      (tpv.variacaoPct ?? 0) < 0
                        ? 'var(--risco)'
                        : (tpv.variacaoPct ?? 0) > 0
                          ? '#067647'
                          : undefined,
                  }}
                >
                  {pct(tpv.variacaoPct)} vs mês anterior
                </span>
              </div>
              <div>
                <span>Média dos 3 meses anteriores</span>
                <strong>{reais(tpv.mediaAnterior3)}</strong>
                <span>{pct(tpv.vsMediaPct)} contra ela</span>
              </div>
              <div>
                <span>Participação na carteira</span>
                <strong>
                  {tpv.participacaoPct == null
                    ? '—'
                    : `${tpv.participacaoPct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`}
                </strong>
                <span>
                  {tpv.posicao ? `${tpv.posicao}ª maior de ${tpv.empresasComTpv}` : '—'} · total{' '}
                  {reais(tpv.totalCarteira)}
                </span>
              </div>
            </div>
            <div className="tpv-barras" role="img" aria-label="TPV dos últimos 12 meses">
              {tpv.serie.map((s, i) => (
                <div key={s.mes}>
                  <span>
                    {s.centavos == null ? '' : reais(s.centavos).replace('R$ ', '').replace(' mi', '')}
                  </span>
                  <span
                    style={{
                      height: s.centavos == null ? 2 : Math.max(3, Math.round((s.centavos / max) * 112)),
                      background:
                        s.centavos == null
                          ? 'var(--borda)'
                          : i === tpv.serie.length - 1
                            ? '#7c3aed'
                            : '#c4b5fd',
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="tpv-meses">
              {tpv.serie.map((s) => (
                <span key={s.mes}>{nomeMes(s.mes)}</span>
              ))}
            </div>
          </>
        )}
        {tpv.alertaQueda && (
          <div className="alerta-queda" role="alert">
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#B42318"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ flex: 'none' }}
            >
              <path d="M12 9v4M12 17h.01" />
              <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            </svg>
            <span>
              <strong>Queda de {Math.abs(tpv.vsMediaPct ?? 0).toLocaleString('pt-BR')}% no TPV</strong>
              Contra a média dos 3 meses anteriores. Movimento caindo é sinal de risco de saída: vale falar
              com o cliente. O limite do alerta fica em Níveis de TPV.
            </span>
          </div>
        )}
      </article>

      <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="linha entre">
          <div>
            <h2 style={{ margin: 0 }}>Por que é {classe}</h2>
            <span className="suave" style={{ fontSize: 12 }}>
              O TPV não muda a saúde: muda a ordem de quem atender primeiro
            </span>
          </div>
          <Link to="/tpv" style={{ fontSize: 13 }}>
            Níveis e pesos
          </Link>
        </div>
        <div className="conta-prioridade">
          <span style={{ background: '#fee4e2', color: '#912018' }}>
            <small>{score == null ? 'Sem dados de saúde' : 'Falta de saúde'}</small>
            <strong>{score == null ? falta : `100 − ${score} = ${falta}`}</strong>
          </span>
          <span aria-hidden="true">×</span>
          <span style={{ background: '#ede9fe', color: '#5b21b6' }}>
            <small>
              {tpv.nivel
                ? `Peso do nível ${tpv.nivel.letra}${tpv.excecao ? ' (fixo)' : ''}`
                : 'Peso (sem TPV)'}
            </small>
            <strong>{fmtPeso(tpv.peso)}</strong>
          </span>
          <span aria-hidden="true">=</span>
          <span style={{ background: fundo, color: texto }}>
            <small>Prioridade</small>
            <strong>
              {valor} · {classe}
            </strong>
          </span>
        </div>
        <div className="escala-prioridade">
          {(['P1', 'P2', 'P3', 'P4', 'P5'] as const).map((p) => (
            <div key={p} className={p === classe ? 'atual' : ''}>
              <span
                className="selo-prioridade"
                style={{
                  background: CORES_PRIORIDADE[p][0],
                  color: CORES_PRIORIDADE[p][1],
                  minWidth: 34,
                  textAlign: 'center',
                }}
              >
                {p}
              </span>
              <span style={{ flex: 1 }}>{TEXTO_PRIORIDADE[p]}</span>
            </div>
          ))}
        </div>
        {tpv.excecao && (
          <p className="suave" style={{ margin: 0, fontSize: 13 }}>
            Nível fixado em {tpv.excecao.letra} por {tpv.excecao.criado_por}: {tpv.excecao.motivo}
            {tpv.excecao.valido_ate
              ? ` (até ${new Date(`${tpv.excecao.valido_ate}T12:00:00`).toLocaleDateString('pt-BR')})`
              : ''}
            .
          </p>
        )}
      </article>
    </section>
  );
}
