import type { DetalheEmpresa } from '../api/tipos';
import { GraficoLinha } from './graficos';
import { eixoReais, nomeMes, nomeMesLongo, pct, reais } from './tpv';

type Tpv = NonNullable<DetalheEmpresa['tpv']>;
const fmtPeso = (p: number) => p.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

/** Card do TPV (números, 12 meses, alerta). Na página da empresa. */
export function SecaoTpv({ tpv }: { tpv: Tpv }) {
  const semTpv = tpv.atual == null;

  return (
    <>
      <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <h2 style={{ margin: 0 }}>TPV no console</h2>
          <span className="suave" style={{ fontSize: 12 }}>
            Quanto a empresa movimenta no mês · último mês fechado: {nomeMesLongo(tpv.mes)}
          </span>
        </div>
        {semTpv ? (
          <p className="suave" style={{ margin: 0 }}>
            Ainda sem TPV de {nomeMesLongo(tpv.mes)}.{' '}
            {tpv.prioridadePor === 'tpv' &&
              ` Enquanto não chegar, a prioridade usa peso neutro (${fmtPeso(tpv.peso)}).`}
          </p>
        ) : (
          <>
            <div className="tpv-numeros">
              <div>
                <span style={{ color: 'var(--roxo-texto)' }}>{nomeMesLongo(tpv.mes)}</span>
                <strong style={{ color: 'var(--roxo-texto)' }}>{reais(tpv.atual)}</strong>
                <span
                  style={{
                    fontWeight: 600,
                    color:
                      (tpv.variacaoPct ?? 0) < 0
                        ? 'var(--risco)'
                        : (tpv.variacaoPct ?? 0) > 0
                          ? 'var(--verde-texto)'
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
            <GraficoLinha
              rotulo="TPV dos últimos 12 meses"
              altura={170}
              pontos={tpv.serie.map((x) => ({ nome: nomeMes(x.mes), valor: x.centavos }))}
              valor={(v) => reais(v)}
              eixo={eixoReais}
            />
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
              stroke="var(--dado-ruim)"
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
              com o cliente. O limite do alerta fica em Regras.
            </span>
          </div>
        )}
      </article>
    </>
  );
}
