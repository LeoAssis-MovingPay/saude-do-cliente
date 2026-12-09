import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useSaudeFonte } from '../api/consultas';
import type { ItemParado, SaudeFonteDados } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { quandoCurto } from '../componentes/Integracoes';
import { nomeMesLongo, reais } from '../componentes/tpv';

const FONTES: Record<string, string> = {
  whatsapp: 'WhatsApp',
  jira: 'Jira',
  tpv: 'TPV',
  sync: 'Sync agendado',
};
const ESTADO = { verde: 'Ok', amarelo: 'Atenção', vermelho: 'Parado', cinza: 'Desligado' } as const;
const OPCOES_DIAS = [3, 7, 15, 30];

const dataHora = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
const diasDesde = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
const n = (v: number | undefined) => (v ?? 0).toLocaleString('pt-BR');

/**
 * Saúde de uma fonte (Logs → "Ver saúde"): quando chegou o último envio, quanto entrou e quanto foi
 * rejeitado, e o que está parado há dias sem atualização. Feita para um problema (como um DSMM sem
 * atualizar) aparecer aqui antes de alguém perceber no dia a dia.
 */
export function SaudeFonte() {
  const { fonte = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const dias = Number(params.get('dias')) || 3;
  const { data, isLoading, error, isFetching } = useSaudeFonte(fonte, dias);
  const nome = FONTES[fonte] ?? fonte;

  if (!FONTES[fonte])
    return (
      <section className="cartao">
        <h1 style={{ fontSize: 20 }}>Fonte desconhecida</h1>
        <Link to="/logs">Voltar para os logs</Link>
      </section>
    );

  return (
    <>
      <nav className="suave">
        <Link to="/logs">Logs</Link> / Saúde · {nome}
      </nav>
      <header className="linha entre" style={{ alignItems: 'flex-end' }}>
        <div>
          <h1>Saúde · {nome}</h1>
          {data?.integracao && (
            <p className="linha" style={{ gap: 8, margin: '6px 0 0' }}>
              <span className={`luz ${data.integracao.luz}`} aria-hidden="true" />
              <strong className={`fonte-estado ${data.integracao.luz}`} style={{ marginLeft: 0 }}>
                {ESTADO[data.integracao.luz]}
              </strong>
              <span className="suave">{data.integracao.motivo}</span>
            </p>
          )}
        </div>
        <div className="linha" role="group" aria-label="Escolher outra fonte" style={{ gap: 6 }}>
          {Object.entries(FONTES).map(([id, rotulo]) => (
            <Link
              key={id}
              to={`/logs/${id}${dias !== 3 ? `?dias=${dias}` : ''}`}
              className={`pilula ${id === fonte ? 'ativa' : ''}`}
              aria-current={id === fonte ? 'page' : undefined}
            >
              {rotulo}
            </Link>
          ))}
        </div>
      </header>

      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}
      {data && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, opacity: isFetching ? 0.75 : 1 }}>
          {(fonte === 'whatsapp' || fonte === 'jira') && (
            <Ingestao
              d={data}
              fonte={fonte}
              dias={dias}
              mudarDias={(v) => setParams(v === 3 ? {} : { dias: String(v) }, { replace: true })}
            />
          )}
          {fonte === 'tpv' && <Tpv d={data} />}
          {fonte === 'sync' && <Sync d={data} />}
          <LogsDaFonte d={data} fonte={fonte} />
        </div>
      )}
    </>
  );
}

function Numero({ rotulo, valor, alerta }: { rotulo: string; valor: string; alerta?: boolean }) {
  return (
    <div className="saude-fonte-numero">
      <strong style={alerta ? { color: 'var(--risco)' } : undefined}>{valor}</strong>
      <span>{rotulo}</span>
    </div>
  );
}

function Ingestao({
  d,
  fonte,
  dias,
  mudarDias,
}: {
  d: SaudeFonteDados;
  fonte: 'whatsapp' | 'jira';
  dias: number;
  mudarDias: (v: number) => void;
}) {
  const ultimo = d.lotes?.[0];
  const t24 = d.totais?.['24h'];
  const t7 = d.totais?.['7d'];
  const parados = d.parados ?? [];
  const nomeParado = fonte === 'jira' ? 'chamados abertos' : 'atendimentos abertos';
  const nomeUm = fonte === 'jira' ? 'chamado aberto' : 'atendimento aberto';

  return (
    <>
      <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ margin: 0 }}>Última execução</h2>
        {ultimo ? (
          <div className="saude-fonte-numeros">
            <Numero rotulo="chegou" valor={quandoCurto(ultimo.recebido_em)} />
            <Numero rotulo="entraram" valor={n(ultimo.aceitos)} />
            <Numero rotulo="duplicados" valor={n(ultimo.duplicados)} />
            <Numero rotulo="rejeitados" valor={n(ultimo.rejeitados)} alerta={ultimo.rejeitados > 0} />
            {fonte === 'whatsapp' ? (
              <Numero rotulo="telefones sem vínculo" valor={n(ultimo.sem_vinculo)} />
            ) : (
              <Numero rotulo="com empresa" valor={n(ultimo.com_empresa)} />
            )}
          </div>
        ) : (
          <p className="suave" style={{ margin: 0 }}>
            Nenhum envio recebido ainda.
          </p>
        )}
        {ultimo?.simulado && (
          <span className="suave" style={{ fontSize: 12 }}>
            Esse último envio foi uma simulação: nada foi gravado.
          </span>
        )}
        <div className="saude-fonte-numeros">
          <Numero rotulo="lotes em 24 h" valor={n(t24?.lotes)} />
          <Numero rotulo="entraram em 24 h" valor={n(t24?.aceitos)} />
          <Numero rotulo="rejeitados em 24 h" valor={n(t24?.rejeitados)} alerta={!!t24?.rejeitados} />
          <Numero rotulo="lotes em 7 dias" valor={n(t7?.lotes)} />
          <Numero rotulo="entraram em 7 dias" valor={n(t7?.aceitos)} />
          <Numero rotulo="rejeitados em 7 dias" valor={n(t7?.rejeitados)} alerta={!!t7?.rejeitados} />
        </div>
      </section>

      <section className="cartao" style={{ padding: 0 }}>
        <div className="linha entre" style={{ padding: '16px 20px 8px' }}>
          <div>
            <h2 style={{ margin: 0 }}>
              {n(d.parados_total)} {d.parados_total === 1 ? nomeUm : nomeParado} sem atualização há mais de{' '}
              {dias} dias
            </h2>
            <span className="suave" style={{ fontSize: 12 }}>
              {fonte === 'jira'
                ? 'Abertos ou aguardando cliente que o Jira não atualiza: ou estão parados de verdade, ou o envio não está trazendo a mudança.'
                : 'Atendimentos de WhatsApp ainda abertos sem mensagem nova.'}
            </span>
          </div>
          <label className="linha" style={{ gap: 6, fontSize: 13 }}>
            Parado há mais de
            <select className="campo" value={dias} onChange={(e) => mudarDias(Number(e.target.value))}>
              {OPCOES_DIAS.map((o) => (
                <option key={o} value={o}>
                  {o} dias
                </option>
              ))}
            </select>
          </label>
        </div>
        {parados.length === 0 ? (
          <p className="suave" style={{ padding: '0 20px 16px', margin: 0 }}>
            Nada parado.
          </p>
        ) : (
          <TabelaParados itens={parados} fonte={fonte} total={d.parados_total ?? parados.length} />
        )}
      </section>

      {!!d.rejeitados?.length && (
        <section className="cartao" style={{ padding: 0 }}>
          <h2 style={{ margin: 0, padding: '16px 20px 8px' }}>Rejeitados nos últimos 7 dias</h2>
          <div className="rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Lote</th>
                  <th>Item</th>
                  <th>Erro</th>
                </tr>
              </thead>
              <tbody>
                {d.rejeitados.map((r, i) => (
                  <tr key={`${r.lote_id}-${r.chave ?? i}`}>
                    <td style={{ whiteSpace: 'nowrap' }}>{dataHora(r.recebido_em)}</td>
                    <td className="suave" style={{ fontSize: 12 }}>
                      {r.lote_id}
                    </td>
                    <td>{r.chave ?? '—'}</td>
                    <td>{r.erro ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!!d.lotes?.length && (
        <section className="cartao" style={{ padding: 0 }}>
          <h2 style={{ margin: 0, padding: '16px 20px 8px' }}>Últimos envios</h2>
          <div className="rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Lote</th>
                  <th>Entraram</th>
                  <th>Duplicados</th>
                  <th>Rejeitados</th>
                  {fonte === 'jira' ? <th>SUP / DSMM</th> : <th>Sem vínculo</th>}
                </tr>
              </thead>
              <tbody>
                {d.lotes.map((l) => (
                  <tr key={l.lote_id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{dataHora(l.recebido_em)}</td>
                    <td className="suave" style={{ fontSize: 12 }}>
                      {l.lote_id}
                      {l.simulado && ' (simulação)'}
                    </td>
                    <td>{n(l.aceitos)}</td>
                    <td>{n(l.duplicados)}</td>
                    <td style={l.rejeitados ? { color: 'var(--risco)', fontWeight: 600 } : undefined}>
                      {n(l.rejeitados)}
                    </td>
                    <td>{fonte === 'jira' ? `${n(l.sup)} / ${n(l.dsmm)}` : n(l.sem_vinculo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

function TabelaParados({ itens, fonte, total }: { itens: ItemParado[]; fonte: string; total: number }) {
  return (
    <div className="rolagem">
      <table className="tabela">
        <thead>
          <tr>
            <th>{fonte === 'jira' ? 'Chamado' : 'Atendimento'}</th>
            <th>Empresa</th>
            <th>Situação</th>
            <th>Sem atualizar</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((t) => (
            <tr key={t.id}>
              <td style={{ minWidth: 240 }}>
                {fonte === 'jira' ? (
                  <Link to={`/tickets?ticket=${encodeURIComponent(t.id)}`} style={{ fontWeight: 600 }}>
                    {t.id}
                  </Link>
                ) : (
                  <strong style={{ fontSize: 12 }}>{t.id}</strong>
                )}
                {t.titulo && <div style={{ fontSize: 13 }}>{t.titulo}</div>}
                {(t.area || t.prioridade) && (
                  <div className="suave" style={{ fontSize: 12 }}>
                    {[t.area?.toUpperCase(), t.prioridade].filter(Boolean).join(' · ')}
                  </div>
                )}
              </td>
              <td>
                {t.empresa_id ? (
                  <Link to={`/empresas/${t.empresa_id}`}>{t.empresa_nome}</Link>
                ) : (
                  <span className="suave">sem empresa</span>
                )}
              </td>
              <td>{t.status}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <strong>{diasDesde(t.atualizado_em)} dias</strong>
                <div className="suave" style={{ fontSize: 12 }}>
                  desde {dataHora(t.atualizado_em)}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {total > itens.length && (
        <p className="suave" style={{ padding: '8px 20px 16px', margin: 0, fontSize: 12 }}>
          Mostrando os {itens.length} mais antigos de {n(total)}.
        </p>
      )}
    </div>
  );
}

function Tpv({ d }: { d: SaudeFonteDados }) {
  const meses = d.meses ?? [];
  return (
    <section className="cartao" style={{ padding: 0 }}>
      <h2 style={{ margin: 0, padding: '16px 20px 8px' }}>TPV recebido por mês</h2>
      {meses.length === 0 ? (
        <p className="suave" style={{ padding: '0 20px 16px', margin: 0 }}>
          Nenhum TPV recebido ainda.
        </p>
      ) : (
        <div className="rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>Mês</th>
                <th>Empresas</th>
                <th>Total</th>
                <th>Último envio</th>
              </tr>
            </thead>
            <tbody>
              {meses.map((m) => (
                <tr key={m.mes}>
                  <td>{nomeMesLongo(m.mes)}</td>
                  <td>{n(m.empresas)}</td>
                  <td>{reais(m.total_centavos)}</td>
                  <td>{dataHora(m.atualizado_em)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const STATUS_SYNC = {
  rodando: 'Rodando',
  ok: 'Ok',
  parcial: 'Parcial',
  erro: 'Erro',
  pulado: 'Pulado',
} as const;

function Sync({ d }: { d: SaudeFonteDados }) {
  const execucoes = d.execucoes ?? [];
  return (
    <section className="cartao" style={{ padding: 0 }}>
      <h2 style={{ margin: 0, padding: '16px 20px 8px' }}>Execuções do sync agendado</h2>
      {execucoes.length === 0 ? (
        <p className="suave" style={{ padding: '0 20px 16px', margin: 0 }}>
          Nenhuma execução ainda. O sync só roda quando está ligado.
        </p>
      ) : (
        <div className="rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>Início</th>
                <th>Fonte</th>
                <th>Situação</th>
                <th>Contagens</th>
                <th>Erro</th>
              </tr>
            </thead>
            <tbody>
              {execucoes.map((e) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {dataHora(e.iniciado_em)}
                    <div className="suave" style={{ fontSize: 12 }}>
                      {e.gatilho}
                      {e.simulado ? ' · simulação' : ''}
                    </div>
                  </td>
                  <td>{e.fonte === '_ciclo' ? 'ciclo' : e.fonte}</td>
                  <td>
                    <span
                      className={`badge ${e.status === 'ok' ? 'saudavel' : e.status === 'erro' ? 'risco' : e.status === 'parcial' ? 'atencao' : 'neutro'}`}
                    >
                      {STATUS_SYNC[e.status] ?? e.status}
                    </span>
                  </td>
                  <td style={{ fontSize: 12 }}>
                    {e.contagens
                      ? Object.entries(e.contagens)
                          .map(([k, v]) => `${k}: ${n(v)}`)
                          .join(' · ')
                      : '—'}
                  </td>
                  <td style={{ fontSize: 12, color: e.erro ? 'var(--risco)' : undefined }}>
                    {e.erro ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function LogsDaFonte({ d, fonte }: { d: SaudeFonteDados; fonte: string }) {
  return (
    <section className="cartao" style={{ padding: 0 }}>
      <div className="linha entre" style={{ padding: '16px 20px 8px' }}>
        <h2 style={{ margin: 0 }}>Logs recentes</h2>
        <Link to={`/logs?q=${encodeURIComponent(fonte)}`} style={{ fontSize: 13 }}>
          Ver todos nos logs
        </Link>
      </div>
      {d.logs.length === 0 ? (
        <p className="suave" style={{ padding: '0 20px 16px', margin: 0 }}>
          Nenhum log desta fonte.
        </p>
      ) : (
        <ul className="saude-fonte-logs">
          {d.logs.map((l) => (
            <li key={l.id}>
              <span className={`logs-nivel ${l.nivel}`}>{l.nivel}</span>
              <span className="suave" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                {dataHora(l.ocorrido_em)}
              </span>
              <span>{l.mensagem}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
