import { type FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  type DadosDemanda,
  type DemandaDetalhe,
  type EventoDemanda,
  ROTULO_STATUS,
  ROTULO_STATUS_IMPEDIMENTO,
  ROTULO_TIPO_IMPEDIMENTO,
  type StatusDemanda,
  useAtualizarDemanda,
  useComentar,
  useDemanda,
  useDesvincularImpedimento,
  useImpedimentos,
  usePedirContexto,
  useVincularImpedimento,
} from '../../api/suporte';
import { Avatar } from '../../componentes/Avatar';
import { Carregando, Falha } from '../../componentes/Estado';
import { BadgeFaixa } from '../../componentes/Faixa';
import { ModalDsmm } from '../../componentes/suporte/ModalDsmm';
import {
  BotaoConversa,
  Campo,
  Idade,
  ModalNovoImpedimento,
  PareceResolvida,
  SeletorDono,
  SeletorEmpresa,
  SeletorPrioridade,
  SeloDsmm,
  SeloOrigem,
  mensagemErro,
} from '../../componentes/suporte/comum';

const STATUS_EDITAVEIS: StatusDemanda[] = [
  'triagem',
  'sem_dono',
  'em_andamento',
  'aguardando_cliente',
  'aguardando_dev',
  'concluida',
  'descartada',
];

const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Detalhe da demanda: a linha do tempo de tudo que aconteceu, e os campos para mover ela. */
export function Demanda() {
  const { id = '' } = useParams();
  const q = useDemanda(id);
  if (q.isLoading) return <Carregando />;
  if (q.error || !q.data) return <Falha erro={q.error} />;
  return <Conteudo d={q.data} />;
}

function Conteudo({ d }: { d: DemandaDetalhe }) {
  const atualizar = useAtualizarDemanda();
  const [editando, setEditando] = useState(false);
  const [titulo, setTitulo] = useState(d.titulo);
  const [descricao, setDescricao] = useState(d.descricao ?? '');
  const [ticket, setTicket] = useState(d.ticket_chave ?? '');
  const [assunto, setAssunto] = useState(d.assunto ?? '');
  useEffect(() => setAssunto(d.assunto ?? ''), [d.assunto]);
  const [dsmm, setDsmm] = useState(false);
  const [bloqueio, setBloqueio] = useState(false);
  useEffect(() => setTicket(d.ticket_chave ?? ''), [d.ticket_chave]);

  const salvar = (campos: DadosDemanda) => atualizar.mutate({ id: d.id, ...campos });
  const fechada = d.status === 'concluida' || d.status === 'descartada';

  return (
    <>
      <header style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Link to="/suporte" className="suave">
          ← Fila
        </Link>
        <div className="linha" style={{ gap: 8 }}>
          <SeloOrigem origem={d.origem} />
          <span className={`badge ${fechada ? 'neutro' : d.bloqueada ? 'risco' : 'atencao'}`}>
            {d.bloqueada && !fechada ? 'Bloqueada (interno)' : ROTULO_STATUS[d.status]}
          </span>
          {!fechada && <Idade desde={d.criado_em} rotulo="Aberta em" />}
          {d.origem_link && <BotaoConversa link={d.origem_link} />}
        </div>
        {editando ? (
          <form
            className="form-suporte"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              salvar({ titulo: titulo.trim(), descricao: descricao.trim() || null });
              setEditando(false);
            }}
          >
            <input
              className="campo"
              required
              maxLength={200}
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
            />
            <textarea
              className="campo area"
              rows={4}
              placeholder="Detalhes"
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
            />
            <div className="linha">
              <button type="submit" className="botao primario" disabled={!titulo.trim()}>
                Salvar
              </button>
              <button type="button" className="botao" onClick={() => setEditando(false)}>
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="linha" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
              <h1 style={{ flex: 1 }}>{d.titulo}</h1>
              <button type="button" className="botao botao-pequeno" onClick={() => setEditando(true)}>
                Editar
              </button>
            </div>
            {d.descricao && <p className="descricao-demanda">{d.descricao}</p>}
          </>
        )}
        {atualizar.error && <p className="erro">{mensagemErro(atualizar.error)}</p>}
      </header>

      {d.encerrar && !fechada && (
        <PareceResolvida id={d.id} motivo={d.encerrar.motivo}>
          {d.encerrar.trechos.map((t) => (
            <p key={t.quando + t.texto} className="suave" style={{ margin: '6px 0 0' }}>
              {quando(t.quando)} · {t.autor ?? (t.lado === 'suporte' ? 'Suporte' : 'Cliente')}: {t.texto}
            </p>
          ))}
        </PareceResolvida>
      )}

      <div className="detalhe-demanda">
        <div className="detalhe-lateral">
          {(d.contexto || d.conversa_ref) && <Contexto d={d} />}
          <LinhaDoTempo d={d} />
        </div>

        <aside className="detalhe-lateral">
          <section className="cartao campos-demanda">
            <label className="rotulo-campo">
              Situação
              <select
                className="campo"
                value={d.status}
                onChange={(e) => salvar({ status: e.target.value as StatusDemanda })}
              >
                {STATUS_EDITAVEIS.map((s) => (
                  <option key={s} value={s}>
                    {ROTULO_STATUS[s]}
                  </option>
                ))}
              </select>
            </label>
            <Campo
              rotulo="Dono"
              render={(id) => (
                <SeletorDono
                  id={id}
                  valor={d.dono_id ?? ''}
                  aoMudar={(v) => salvar({ dono_id: v || null })}
                />
              )}
            />
            <Campo
              rotulo="Prioridade"
              render={(id) => (
                <SeletorPrioridade id={id} valor={d.prioridade} aoMudar={(v) => salvar({ prioridade: v })} />
              )}
            />
            <Campo
              rotulo="Empresa"
              render={(id) => (
                <SeletorEmpresa
                  id={id}
                  valor={d.empresa_id ?? ''}
                  aoMudar={(v) => salvar({ empresa_id: v || null })}
                />
              )}
            />
            {d.empresa_id && (
              <div className="linha entre saude-da-empresa">
                <span className="linha" style={{ gap: 6 }}>
                  Saúde: <BadgeFaixa faixa={d.empresa_faixa} />
                  {d.empresa_score != null && <strong>{Math.round(d.empresa_score)}</strong>}
                </span>
                <Link to={`/empresas/${d.empresa_id}`}>Ver empresa →</Link>
              </div>
            )}
            <div className="rotulo-campo">
              DSMM
              {d.dsmm_chave ? (
                <div className="linha entre" style={{ gap: 8 }}>
                  <SeloDsmm d={d} comLink />
                  <button
                    type="button"
                    className="botao-link"
                    onClick={() => salvar({ dsmm_chave: null })}
                    title="Esta demanda não depende mais desta DSMM"
                  >
                    Desligar
                  </button>
                </div>
              ) : (
                <button type="button" className="botao" disabled={fechada} onClick={() => setDsmm(true)}>
                  Abrir ou ligar DSMM
                </button>
              )}
            </div>
            <label className="rotulo-campo">
              Ticket (SUP)
              <input
                className="campo"
                placeholder="SUP-1234"
                value={ticket}
                onChange={(e) => setTicket(e.target.value)}
                onBlur={() =>
                  ticket.trim().toUpperCase() !== (d.ticket_chave ?? '') &&
                  salvar({ ticket_chave: ticket.trim() || null })
                }
              />
            </label>
            <label className="rotulo-campo">
              Assunto
              <input
                className="campo"
                placeholder="repasse-atrasado"
                title="Demandas do mesmo assunto no mesmo dia viram problema em massa"
                maxLength={60}
                value={assunto}
                onChange={(e) => setAssunto(e.target.value)}
                onBlur={() =>
                  assunto.trim() !== (d.assunto ?? '') && salvar({ assunto: assunto.trim() || null })
                }
              />
            </label>
            {d.problema_id && (
              <Link to="/suporte/massa" className="etiqueta tom-a">
                Faz parte de um problema em massa →
              </Link>
            )}
            <label className="rotulo-campo">
              Prazo
              <input
                className="campo"
                type="date"
                value={d.prazo_em ? d.prazo_em.slice(0, 10) : ''}
                onChange={(e) =>
                  salvar({ prazo_em: e.target.value ? `${e.target.value}T23:59:00-03:00` : null })
                }
              />
            </label>
            <dl className="metadados">
              <dt>Quem pediu</dt>
              <dd>{d.solicitante ?? '—'}</dd>
              <dt>Criada por</dt>
              <dd>
                {d.criado_por ?? '—'} · {quando(d.criado_em)}
              </dd>
              <dt>Nesta situação desde</dt>
              <dd>{quando(d.status_desde)}</dd>
            </dl>
          </section>

          <ImpedimentosDaDemanda d={d} aoBloquear={() => setBloqueio(true)} />
        </aside>
      </div>

      {dsmm && <ModalDsmm alvo={{ tipo: 'demandas', id: d.id }} aoFechar={() => setDsmm(false)} />}
      {bloqueio && <ModalNovoImpedimento demandaId={d.id} aoFechar={() => setBloqueio(false)} />}
    </>
  );
}

const ICONE_EVENTO: Record<EventoDemanda['tipo'], string> = {
  criada: '✦',
  status: '→',
  dono: '👤',
  comentario: '💬',
  campo: '✎',
  impedimento: '🚧',
  dsmm: '⚙',
  massa: '⚠',
  cliente: '💬',
};

/** O que o Grok já separou da conversa, para ninguém precisar reler tudo no Chatwoot. */
function Contexto({ d }: { d: DemandaDetalhe }) {
  const pedir = usePedirContexto();
  const c = d.contexto;
  const esperando = !!d.contexto_pedido_em;
  const secoes = [
    ['Próximo passo', c?.proximo_passo],
    ['Problema', c?.problema],
    ['Como replicar', c?.como_replicar],
    ['Evidências', c?.evidencias],
    ['Observações', c?.observacoes],
  ] as const;
  return (
    <section className="cartao contexto-demanda">
      <div className="linha entre">
        <h2>Contexto</h2>
        {d.conversa_ref && !esperando && (
          <button
            type="button"
            className="botao botao-pequeno"
            disabled={pedir.isPending}
            onClick={() => pedir.mutate(d.id)}
          >
            {c?.resumo ? 'Atualizar contexto' : 'Escrever contexto com o Grok'}
          </button>
        )}
      </div>
      {esperando && (
        <p className="suave" role="status">
          O Grok está lendo a conversa. O resumo aparece aqui em alguns minutos.
        </p>
      )}
      {pedir.error && <p className="erro">{mensagemErro(pedir.error)}</p>}
      {c?.resumo && <p>{c.resumo}</p>}
      {secoes.map(
        ([t, v]) =>
          v && (
            <div key={t}>
              <h3>{t}</h3>
              <p>{v}</p>
            </div>
          ),
      )}
      {!!c?.trechos.length && (
        <details open={!c.resumo}>
          <summary>Trechos da conversa ({c.trechos.length})</summary>
          <ol className="trechos">
            {c.trechos.map((t) => (
              <li key={`${t.quando}${t.texto}`} className={t.lado}>
                <span className="suave">
                  {t.autor ?? (t.lado === 'cliente' ? 'Cliente' : 'Suporte')} · {quando(t.quando)}
                </span>
                <p>{t.texto}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

function LinhaDoTempo({ d }: { d: DemandaDetalhe }) {
  const comentar = useComentar();
  const [texto, setTexto] = useState('');
  return (
    <section className="cartao linha-do-tempo">
      <h2>Linha do tempo</h2>
      <ol>
        {d.eventos.map((e) => (
          <li key={e.id} className={`evento ${e.tipo === 'campo' ? '' : e.tipo}`}>
            <span className="evento-icone" aria-hidden="true">
              {ICONE_EVENTO[e.tipo]}
            </span>
            <div>
              {e.tipo === 'comentario' ? (
                <>
                  <div className="linha" style={{ gap: 8 }}>
                    <Avatar nome={e.autor ?? '?'} foto={null} tamanho={22} />
                    <strong>{e.autor ?? 'Alguém'}</strong>
                    <span className="suave">{quando(e.criado_em)}</span>
                  </div>
                  <p className="evento-comentario">{e.texto}</p>
                </>
              ) : (
                <>
                  <span>{e.texto}</span>
                  <span className="suave">
                    {' '}
                    · {e.autor ?? 'sistema'} · {quando(e.criado_em)}
                  </span>
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
      <form
        className="form-suporte"
        onSubmit={(e) => {
          e.preventDefault();
          comentar.mutate({ id: d.id, texto: texto.trim() }, { onSuccess: () => setTexto('') });
        }}
      >
        <label className="rotulo-campo">
          Comentário
          <textarea
            className="campo area"
            rows={3}
            placeholder="O que foi feito, o que falta, com quem falou…"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </label>
        {comentar.error && <p className="erro">{mensagemErro(comentar.error)}</p>}
        <div className="linha" style={{ justifyContent: 'flex-end' }}>
          <button type="submit" className="botao primario" disabled={comentar.isPending || !texto.trim()}>
            Comentar
          </button>
        </div>
      </form>
    </section>
  );
}

function ImpedimentosDaDemanda({ d, aoBloquear }: { d: DemandaDetalhe; aoBloquear: () => void }) {
  const abertos = useImpedimentos('abertos');
  const vincular = useVincularImpedimento();
  const desvincular = useDesvincularImpedimento();
  const ligados = new Set(d.impedimentos.map((i) => i.id));
  const disponiveis = abertos.data?.filter((i) => !ligados.has(i.id)) ?? [];
  const erro = vincular.error ?? desvincular.error;

  return (
    <section className="cartao campos-demanda">
      <div className="linha entre">
        <h2>Impedimentos</h2>
        <button type="button" className="botao botao-pequeno perigo" onClick={aoBloquear}>
          🚧 Estou bloqueado
        </button>
      </div>
      {!d.impedimentos.length && (
        <p className="suave" style={{ margin: 0 }}>
          Nada interno travando esta demanda.
        </p>
      )}
      {d.impedimentos.map((i) => (
        <div key={i.id} className={`impedimento-ligado ${i.status}`}>
          <div>
            <Link to="/suporte/impedimentos">{i.titulo}</Link>
            <div className="suave" style={{ fontSize: 12 }}>
              {ROTULO_TIPO_IMPEDIMENTO[i.tipo]}
              {i.recurso ? ` · ${i.recurso}` : ''} · {ROTULO_STATUS_IMPEDIMENTO[i.status]}
            </div>
          </div>
          <button
            type="button"
            className="botao-link"
            onClick={() => desvincular.mutate({ id: i.id, demanda_id: d.id })}
            title="Esta demanda não depende mais deste impedimento"
          >
            Desligar
          </button>
        </div>
      ))}
      {!!disponiveis.length && (
        <label className="rotulo-campo">
          Travada por um impedimento que já existe?
          <select
            className="campo"
            value=""
            onChange={(e) => e.target.value && vincular.mutate({ id: e.target.value, demanda_id: d.id })}
          >
            <option value="">Escolha o impedimento…</option>
            {disponiveis.map((i) => (
              <option key={i.id} value={i.id}>
                {i.titulo}
              </option>
            ))}
          </select>
        </label>
      )}
      {erro && <p className="erro">{mensagemErro(erro)}</p>}
    </section>
  );
}
