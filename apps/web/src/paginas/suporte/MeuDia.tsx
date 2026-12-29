import { Link, useNavigate } from 'react-router-dom';
import { useEu } from '../../api/conta';
import {
  type Aviso,
  type DemandaResumo,
  ROTULO_STATUS,
  idade,
  useAtualizarDemanda,
  useAvisos,
  useDemandas,
  useLerAvisos,
  useMeuDia,
  useSemResposta,
} from '../../api/suporte';
import { Avatar } from '../../componentes/Avatar';
import { Carregando, Falha } from '../../componentes/Estado';
import { BadgeFaixa } from '../../componentes/Faixa';
import {
  AvisoImpedimentos,
  BotaoConversa,
  Idade,
  PareceResolvida,
  SaudeRuim,
  SeloDsmm,
  SeloOrigem,
  SeloPrioridade,
  mensagemErro,
} from '../../componentes/suporte/comum';
import { Numero } from './Fila';
import { AvisoFoto, LinhaConversa } from './SemResposta';

const dia = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

function prazo(d: DemandaResumo): { texto: string; tom: string; ordem: number } | null {
  if (!d.prazo_em) return null;
  const alvo = new Date(d.prazo_em);
  const hoje = dia(new Date());
  const quando = dia(alvo);
  if (alvo.getTime() < Date.now()) return { texto: 'Prazo vencido', tom: 'tom-r', ordem: 0 };
  if (quando === hoje) return { texto: 'Vence hoje', tom: 'tom-a', ordem: 1 };
  return {
    texto: `Prazo ${alvo.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })}`,
    tom: 'tom-cinza',
    ordem: 3,
  };
}

const SEMANA = 7 * 86_400_000;

/** Primeira tela de quem chega: os números, o que é meu e o próximo passo, o que mudou e quem está esperando. */
export function MeuDia() {
  const eu = useEu();
  const minhas = useDemandas({
    dono: 'eu',
    status: ['em_andamento', 'aguardando_cliente', 'aguardando_dev'],
  });
  const semDono = useDemandas({ status: ['sem_dono'] });
  const triagem = useDemandas({ status: ['triagem'] });
  const espera = useSemResposta();
  const extra = useMeuDia();
  const erro = minhas.error ?? semDono.error;

  // sem prazo fica no meio (2); aguardando outros vai para o fim, a não ser que o prazo tenha chegado
  const peso = (d: DemandaResumo) => {
    const p = prazo(d)?.ordem ?? 2;
    return p <= 1 ? p : d.status === 'em_andamento' ? p : p + 10;
  };
  const ordenadas = [...(minhas.data ?? [])].sort((a, b) => peso(a) - peso(b));
  const vencem = ordenadas.filter((d) => (prazo(d)?.ordem ?? 9) <= 1).length;
  const resolvidas = ordenadas.filter((d) => d.encerrar_motivo).length;
  const conversas = espera.data?.conversas ?? [];
  // quem espera há meses esconde quem escreveu hoje: as antigas viram só um número
  const recentes = conversas.filter((c) => Date.now() - Date.parse(c.esperando_desde) < SEMANA);
  const x = extra.data;

  return (
    <>
      <header>
        <span className="suave" style={{ fontSize: 13 }}>
          Suporte ·{' '}
          {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
        </span>
        <h1>Meu dia{eu.data ? `, ${eu.data.nome.split(' ')[0]}` : ''}</h1>
      </header>
      <AvisoImpedimentos />
      <section className="grade" style={{ ['--min' as string]: '140px' }}>
        <Numero
          rotulo="Minhas em aberto"
          valor={minhas.data?.length}
          tom="tom-b"
          nota={
            resolvidas
              ? `${resolvidas} parece${resolvidas > 1 ? 'm' : ''} resolvida${resolvidas > 1 ? 's' : ''}`
              : 'com você agora'
          }
        />
        <Numero
          rotulo="Prazo hoje ou vencido"
          valor={minhas.data ? vencem : undefined}
          tom={vencem ? 'tom-r' : 'tom-cinza'}
          nota="das suas"
        />
        <Numero
          rotulo="Na triagem"
          valor={triagem.data?.length}
          tom={triagem.data?.length ? 'tom-roxo' : 'tom-cinza'}
          para="/suporte/triagem"
          nota={x ? `${x.novas_hoje} chegaram hoje` : ''}
        />
        <Numero
          rotulo="Sem resposta"
          valor={espera.data ? conversas.length : undefined}
          tom={recentes.length ? 'tom-a' : 'tom-cinza'}
          para="/suporte/sem-resposta"
          nota={`${recentes.length} nos últimos 7 dias`}
        />
        <Numero
          rotulo="Você concluiu"
          valor={x?.conclui_hoje}
          tom="tom-g"
          nota={x ? `hoje · ${x.conclui_semana} em 7 dias · time: ${x.time_hoje} hoje` : ''}
        />
      </section>
      <Avisos />
      {minhas.isLoading || semDono.isLoading ? (
        <Carregando />
      ) : erro ? (
        <Falha erro={erro} />
      ) : (
        <div className="meu-dia">
          <div className="meu-dia-coluna">
            <section className="cartao lista-simples">
              <h2>Minhas ({ordenadas.length})</h2>
              {ordenadas.map((d) => (
                <LinhaDemanda key={d.id} d={d} detalhada />
              ))}
              {!ordenadas.length && <p className="suave vazio">Nada com você. Pegue uma das pendências.</p>}
            </section>
            <section className="cartao lista-simples">
              <h2>O que mudou nas suas</h2>
              {x?.mudou.map((m) => (
                <article key={m.id} className="linha-simples">
                  <div className="linha-simples-texto">
                    <Link to={`/suporte/demandas/${m.demanda_id}`}>
                      <strong>{m.titulo}</strong>
                    </Link>
                    <p>
                      {m.texto}{' '}
                      <span className="suave">
                        · {m.autor ?? 'painel'}, há {idade(m.criado_em)}
                      </span>
                    </p>
                  </div>
                </article>
              ))}
              {x && !x.mudou.length && (
                <p className="suave vazio">Ninguém mexeu nas suas demandas nos últimos 3 dias.</p>
              )}
            </section>
          </div>
          <div className="meu-dia-coluna">
            <section className="cartao lista-simples">
              <h2>Pendências do suporte ({semDono.data?.length ?? 0})</h2>
              {semDono.data?.slice(0, 8).map((d) => (
                <LinhaDemanda key={d.id} d={d} pegar={eu.data?.id ?? undefined} />
              ))}
              {(semDono.data?.length ?? 0) > 8 && <Link to="/suporte">Ver todas na Fila →</Link>}
              {!semDono.data?.length && <p className="suave vazio">Nenhuma demanda sem dono.</p>}
            </section>
            {!!triagem.data?.length && (
              <section className="cartao lista-simples">
                <div className="linha entre">
                  <h2>Para triar primeiro</h2>
                  <Link to="/suporte/triagem">Ver as {triagem.data.length} →</Link>
                </div>
                {triagem.data.slice(0, 4).map((d) => (
                  <LinhaDemanda key={d.id} d={d} pegar={eu.data?.id ?? undefined} />
                ))}
              </section>
            )}
            {!!x?.clientes.length && (
              <section className="cartao lista-simples">
                <h2>Clientes que pedem cuidado</h2>
                {x.clientes.map((c) => (
                  <article key={c.id} className="linha-simples">
                    <div className="linha-simples-texto">
                      <Link to={`/empresas/${c.id}`}>
                        <strong>{c.nome}</strong>
                      </Link>
                      <span className="suave">
                        {c.demandas} demanda{c.demandas === 1 ? '' : 's'} aberta{c.demandas === 1 ? '' : 's'}
                        {c.minhas ? ` (${c.minhas} sua${c.minhas === 1 ? '' : 's'})` : ''}
                        {c.sem_resposta
                          ? ` · ${c.sem_resposta} conversa${c.sem_resposta === 1 ? '' : 's'} sem resposta`
                          : ''}
                      </span>
                    </div>
                    <span className="linha" style={{ gap: 8 }}>
                      <strong>{c.score ?? '—'}</strong>
                      <BadgeFaixa faixa={c.faixa} />
                    </span>
                  </article>
                ))}
              </section>
            )}
            {!!x?.time.length && (
              <section className="cartao lista-simples">
                <h2>Como está o time</h2>
                {x.time.map((t) => (
                  <article key={t.id} className="linha-simples">
                    <span className="linha" style={{ gap: 8 }}>
                      <Avatar nome={t.nome} foto={t.foto} tamanho={28} />
                      <strong>{t.nome}</strong>
                    </span>
                    <span className="suave">
                      {t.em_andamento} em andamento · {t.aguardando} aguardando
                      {t.vencidas > 0 && (
                        <>
                          {' '}
                          <span className="etiqueta tom-r">
                            {t.vencidas} vencida{t.vencidas === 1 ? '' : 's'}
                          </span>
                        </>
                      )}
                    </span>
                  </article>
                ))}
              </section>
            )}
          </div>
        </div>
      )}
      {espera.data && (
        <section className="cartao lista-simples">
          <div className="linha entre">
            <h2>Sem resposta nos últimos 7 dias ({recentes.length})</h2>
            {conversas.length > 0 && <Link to="/suporte/sem-resposta">Ver as {conversas.length} →</Link>}
          </div>
          <AvisoFoto d={espera.data} />
          {recentes.slice(0, 6).map((c) => (
            <LinhaConversa key={c.conversa_ref} c={c} />
          ))}
          {!recentes.length && espera.data.atualizado_em && (
            <p className="suave vazio">Todo mundo desta semana foi respondido.</p>
          )}
          {conversas.length > recentes.length && (
            <p className="suave" style={{ margin: 0 }}>
              Outras {conversas.length - recentes.length} esperam há mais de 7 dias.
            </p>
          )}
        </section>
      )}
    </>
  );
}

/** `detalhada` = nas minhas: mostra o próximo passo e há quanto tempo está parada na situação. */
function LinhaDemanda({ d, pegar, detalhada }: { d: DemandaResumo; pegar?: string; detalhada?: boolean }) {
  const atualizar = useAtualizarDemanda();
  const p = prazo(d);
  return (
    <article className="linha-simples">
      <div className="linha-simples-texto">
        <Link to={`/suporte/demandas/${d.id}`}>
          <strong>{d.titulo}</strong>
        </Link>
        <div className="linha" style={{ gap: 6 }}>
          <SeloOrigem origem={d.origem} />
          <span className="suave">{d.empresa_nome ?? d.solicitante ?? 'Sem empresa'}</span>
          <SaudeRuim faixa={d.empresa_faixa} />
          <SeloPrioridade prioridade={d.prioridade} />
          {p && <span className={`etiqueta ${p.tom}`}>{p.texto}</span>}
          <SeloDsmm d={d} />
          {d.bloqueada && <span className="etiqueta tom-r">🚧 Bloqueada</span>}
          {!pegar && !detalhada && d.status !== 'em_andamento' && (
            <span className="etiqueta tom-cinza">{ROTULO_STATUS[d.status]}</span>
          )}
        </div>
        {detalhada && !d.encerrar_motivo && (d.proximo_passo || d.resumo) && (
          <p>
            {d.proximo_passo ? (
              <>
                <strong>Próximo passo:</strong> {d.proximo_passo}
              </>
            ) : (
              d.resumo
            )}
          </p>
        )}
        {detalhada && (
          <span className="suave" style={{ fontSize: 12 }}>
            {ROTULO_STATUS[d.status]} há {idade(d.status_desde)}
            {d.solicitante && d.empresa_nome ? ` · pedido por ${d.solicitante}` : ''}
            {d.ticket_chave ? ` · ${d.ticket_chave}` : ''}
          </span>
        )}
        {d.encerrar_motivo && <PareceResolvida id={d.id} motivo={d.encerrar_motivo} />}
        {atualizar.error && <p className="erro">{mensagemErro(atualizar.error)}</p>}
      </div>
      <div className="linha linha-simples-acoes">
        <Idade desde={d.criado_em} rotulo="Aberta em" />
        {detalhada && d.origem_link && <BotaoConversa link={d.origem_link} />}
        {pegar && (
          <button
            type="button"
            className="botao botao-pequeno primario"
            disabled={atualizar.isPending}
            onClick={() => atualizar.mutate({ id: d.id, dono_id: pegar })}
          >
            Pegar para mim
          </button>
        )}
      </div>
    </article>
  );
}

function Avisos() {
  const { data } = useAvisos();
  const ler = useLerAvisos();
  const navegar = useNavigate();
  if (!data?.length) return null;
  const abrir = (a: Aviso) => {
    ler.mutate([a.id]);
    navegar(a.demanda_id ? `/suporte/demandas/${a.demanda_id}` : '/suporte/massa');
  };
  return (
    <section className="cartao lista-simples" aria-label="Avisos">
      <div className="linha entre">
        <h2>Avisos ({data.length})</h2>
        <button
          type="button"
          className="botao-link"
          disabled={ler.isPending}
          onClick={() => ler.mutate(data.map((a) => a.id))}
        >
          Marcar todos como lidos
        </button>
      </div>
      {data.map((a) => (
        <article key={a.id} className={`linha-simples aviso-suporte ${a.tipo}`}>
          <div className="linha-simples-texto">
            <strong>{a.titulo}</strong>
            <p>
              {a.texto} <span className="suave">· há {idade(a.criado_em)}</span>
            </p>
          </div>
          <div className="linha linha-simples-acoes">
            <button type="button" className="botao botao-pequeno" onClick={() => ler.mutate([a.id])}>
              Lido
            </button>
            <button type="button" className="botao botao-pequeno primario" onClick={() => abrir(a)}>
              Abrir
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
