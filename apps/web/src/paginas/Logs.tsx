import { Fragment, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAndamentoRecalculo, useRecalcularSaude } from '../api/consultas';
import { useAdmin } from '../api/conta';
import {
  type LinhaLog,
  type NivelLog,
  type PainelLogs,
  useIntegracoes,
  useLogs,
  useResumoLogs,
} from '../api/logs';
import { Carregando, Falha } from '../componentes/Estado';
import { quandoCurto } from '../componentes/Integracoes';

const NIVEIS: { valor: '' | NivelLog; rotulo: string }[] = [
  { valor: '', rotulo: 'Todos' },
  { valor: 'erro', rotulo: 'Erros' },
  { valor: 'aviso', rotulo: 'Avisos' },
  { valor: 'info', rotulo: 'Info' },
];
/** Conexões verificadas pelo servidor: não têm lotes para abrir em "Ver saúde". */
const BANCOS = ['mysql', 'mongodb'];
const ESTADO_CURTO = { verde: 'Ok', amarelo: 'Atenção', vermelho: 'Parado', cinza: 'Desligado' } as const;
const ROTULO_NIVEL: Record<NivelLog, string> = { erro: 'Erro', aviso: 'Aviso', info: 'Info' };

const hora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

/**
 * Logs: o que roda em volta do painel e o que deu erro. Cada modo tem a sua tela: a Saúde mostra os envios de
 * WhatsApp/Jira/TPV e o servidor; o Suporte, só as rotinas dele (demandas e DSMM).
 * No topo, a situação de cada conexão e de cada fonte, com o motivo por extenso (o menu mostra só o resumo).
 */
export function Logs({ painel }: { painel: PainelLogs }) {
  const suporte = painel === 'suporte';
  const [params, setParams] = useSearchParams();
  const nivel = (params.get('nivel') ?? '') as '' | NivelLog;
  const origem = params.get('origem') ?? '';
  const qUrl = params.get('q') ?? '';
  const [busca, setBusca] = useState(qUrl);
  const [aberto, setAberto] = useState<string | null>(null);

  const mudar = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  // busca só depois de parar de digitar
  // biome-ignore lint/correctness/useExhaustiveDependencies: mudar lê os params atuais
  useEffect(() => {
    const t = setTimeout(() => {
      if (busca.trim() !== qUrl) mudar('q', busca.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [busca]);

  const integracoes = useIntegracoes(painel);
  const resumo = useResumoLogs(painel);
  const lista = useLogs({
    painel,
    nivel: nivel || undefined,
    origem: origem || undefined,
    q: qUrl || undefined,
  });
  const linhas: LinhaLog[] = lista.data?.pages.flat() ?? [];

  return (
    <>
      <header className="linha entre" style={{ alignItems: 'flex-end' }}>
        <div>
          <span className="suave" style={{ fontSize: 13 }}>
            {suporte ? 'Suporte · atualiza' : 'Atualiza'} sozinho a cada 30 s · guarda 90 dias
          </span>
          <h1>Logs</h1>
          <p className="suave" style={{ margin: '4px 0 0', maxWidth: 760 }}>
            {suporte
              ? 'O que as rotinas do Suporte rodaram, e o que deu erro: a leitura do WhatsApp que alimenta Sem resposta e Triagem, e o status das DSMMs no Jira.'
              : 'O que o Grok e as rotinas em volta do painel rodaram, e o que deu erro. Cada lote que chega e cada queda de conexão com os bancos também aparecem aqui.'}
          </p>
        </div>
        <button
          type="button"
          className="botao"
          onClick={() => {
            void lista.refetch();
            void integracoes.refetch();
            void resumo.refetch();
          }}
        >
          Atualizar
        </button>
      </header>

      {!suporte && <Recalcular />}

      {integracoes.data && (
        <section className="fontes-cartoes">
          {integracoes.data.map((i) => (
            <div key={i.id} className={`fonte-cartao ${i.luz}`}>
              <div className="linha" style={{ gap: 8 }}>
                <span className={`luz ${i.luz}`} aria-hidden="true" />
                <strong>{i.nome}</strong>
                <span className={`fonte-estado ${i.luz}`}>{ESTADO_CURTO[i.luz]}</span>
              </div>
              <p>{i.motivo}</p>
              <div className="linha entre" style={{ gap: 8 }}>
                <span className="suave" style={{ fontSize: 12 }}>
                  {BANCOS.includes(i.id) ? 'Verificado' : 'Último'}: {quandoCurto(i.ultimo)}
                </span>
                {!suporte && !BANCOS.includes(i.id) && (
                  <Link to={`/logs/${i.id}`} className="botao botao-pequeno">
                    Ver saúde
                  </Link>
                )}
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="cartao" style={{ padding: 0 }}>
        <div className="logs-filtros">
          <div className="linha" style={{ gap: 6 }} role="group" aria-label="Nível">
            {NIVEIS.map((n) => (
              <button
                key={n.valor}
                type="button"
                className={`pilula ${nivel === n.valor ? 'ativa' : ''}`}
                aria-pressed={nivel === n.valor}
                onClick={() => mudar('nivel', n.valor)}
              >
                {n.rotulo}
                {n.valor === 'erro' && !!resumo.data?.erros_24h && (
                  <span className="logs-contador-erro">{resumo.data.erros_24h}</span>
                )}
              </button>
            ))}
          </div>
          <select
            className="campo"
            aria-label="Origem"
            value={origem}
            onChange={(e) => mudar('origem', e.target.value)}
            style={{ width: 'auto', minWidth: 180 }}
          >
            <option value="">Todas as origens</option>
            {resumo.data?.origens.map((o) => (
              <option key={o.origem} value={o.origem}>
                {o.origem} ({o.total}
                {o.erros ? `, ${o.erros} erro${o.erros > 1 ? 's' : ''}` : ''})
              </option>
            ))}
            {origem && !resumo.data?.origens.some((o) => o.origem === origem) && (
              <option value={origem}>{origem}</option>
            )}
          </select>
          <input
            className="campo"
            type="search"
            aria-label="Pesquisar nos logs"
            placeholder="Pesquisar na mensagem ou nos detalhes"
            style={{ width: 'min(360px, 100%)' }}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>

        {lista.isLoading ? (
          <Carregando />
        ) : lista.error ? (
          <Falha erro={lista.error} />
        ) : !linhas.length ? (
          <div className="logs-vazio">
            <strong>Nenhum log {nivel || origem || qUrl ? 'com esse filtro' : 'ainda'}.</strong>
            <span className="suave">
              {suporte ? (
                <>
                  A rotina <code>demandas</code> do grok-servidor registra aqui cada análise. Veja{' '}
                  <code>infra/grok-servidor/LEIA-ME.md</code>.
                </>
              ) : (
                <>
                  O Grok e as rotinas mandam logs com <code>POST /api/v1/logs</code> (token de ingest). Veja{' '}
                  <code>docs/logs.md</code>.
                </>
              )}
            </span>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="tabela logs-tabela">
              <thead>
                <tr>
                  <th style={{ width: 150 }}>Quando</th>
                  <th style={{ width: 80 }}>Nível</th>
                  <th style={{ width: 130 }}>Origem</th>
                  <th>Mensagem</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => {
                  const expandido = aberto === l.id;
                  return (
                    <Fragment key={l.id}>
                      <tr className={`logs-linha ${l.nivel} ${expandido ? 'aberta' : ''}`}>
                        <td className="logs-hora">{hora(l.ocorrido_em)}</td>
                        <td>
                          <span className={`logs-nivel ${l.nivel}`}>{ROTULO_NIVEL[l.nivel]}</span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="logs-origem"
                            title="Filtrar por esta origem"
                            onClick={() => mudar('origem', l.origem)}
                          >
                            {l.origem}
                          </button>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="logs-mensagem"
                            aria-expanded={expandido}
                            onClick={() => setAberto(expandido ? null : l.id)}
                          >
                            {l.mensagem}
                          </button>
                        </td>
                      </tr>
                      {expandido && (
                        <tr className="logs-detalhe">
                          <td colSpan={4}>
                            <div className="linha" style={{ gap: 18, fontSize: 12 }}>
                              <span>
                                <span className="suave">Enviado por</span> {l.enviado_por ?? '—'}
                              </span>
                              <span>
                                <span className="suave">Recebido</span> {hora(l.recebido_em)}
                              </span>
                              <span>
                                <span className="suave">id</span> {l.id}
                              </span>
                            </div>
                            {l.detalhes != null ? (
                              <pre>{JSON.stringify(l.detalhes, null, 2)}</pre>
                            ) : (
                              <p className="suave" style={{ margin: '8px 0 0', fontSize: 13 }}>
                                Sem detalhes.
                              </p>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {lista.hasNextPage && (
              <div style={{ padding: 16, textAlign: 'center' }}>
                <button
                  type="button"
                  className="botao"
                  disabled={lista.isFetchingNextPage}
                  onClick={() => void lista.fetchNextPage()}
                >
                  {lista.isFetchingNextPage ? 'Carregando…' : 'Carregar mais antigos'}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </>
  );
}

/**
 * Recalcular a saúde de todos agora. Sem isso, a saúde só muda quando entra dado novo ou na rodada das
 * 08:00. "Refazer as métricas" reconstrói antes as métricas diárias do período (depois de correções em
 * massa de cadastro ou vínculos); é mais demorado.
 */
function Recalcular() {
  const admin = useAdmin();
  const [refazer, setRefazer] = useState(false);
  const [dias, setDias] = useState(120);
  const [acompanhando, setAcompanhando] = useState(false);
  const recalcular = useRecalcularSaude();
  const andamento = useAndamentoRecalculo(acompanhando);
  const a = andamento.data ?? recalcular.data;
  // para de consultar quando as filas esvaziam
  useEffect(() => {
    if (acompanhando && andamento.data?.concluido) setAcompanhando(false);
  }, [acompanhando, andamento.data]);
  if (!admin) return null;

  return (
    <section className="cartao linha entre" style={{ gap: 12 }}>
      <div style={{ minWidth: 0, flex: '1 1 320px' }}>
        <strong>Recalcular saúde</strong>
        <p className="suave" style={{ margin: '2px 0 0', fontSize: 13 }}>
          Recalcula agora a saúde de todas as empresas e usuários, sem esperar dado novo nem a rodada das
          08:00.
        </p>
      </div>
      <label className="linha" style={{ gap: 6, fontSize: 13 }}>
        <input type="checkbox" checked={refazer} onChange={(e) => setRefazer(e.target.checked)} />
        Refazer também as métricas dos últimos
        <input
          className="campo"
          type="number"
          min={1}
          max={365}
          style={{ width: 72 }}
          disabled={!refazer}
          value={dias}
          onChange={(e) => setDias(Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
        />
        dias
      </label>
      <button
        type="button"
        className="botao primario"
        disabled={recalcular.isPending || acompanhando}
        onClick={() =>
          recalcular.mutate(
            { metricas_dias: refazer ? dias : 0 },
            { onSuccess: (r) => setAcompanhando(!r.concluido) },
          )
        }
      >
        {recalcular.isPending ? 'Pedindo…' : acompanhando ? 'Recalculando…' : 'Recalcular agora'}
      </button>
      {recalcular.error ? (
        <span className="erro" style={{ flexBasis: '100%' }}>
          Não deu para pedir o recálculo.
        </span>
      ) : a && (recalcular.isSuccess || acompanhando) ? (
        <span className="suave" style={{ flexBasis: '100%', fontSize: 13 }} role="status">
          {a.concluido
            ? 'Recálculo concluído.'
            : `Na fila: ${a.metricas_pendentes} bloco(s) de métricas e ${a.saude_pendentes} de saúde.`}
          {recalcular.data?.pares ? ` ${recalcular.data.pares} dia(s) de métricas refeitos.` : ''}
        </span>
      ) : null}
    </section>
  );
}
