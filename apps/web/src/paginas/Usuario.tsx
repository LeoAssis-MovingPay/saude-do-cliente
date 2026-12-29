import { type ReactNode, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useUsuario } from '../api/consultas';
import { useAdmin } from '../api/conta';
import { ROTULO_PRIORIDADE, ROTULO_STATUS, idade, linkJira } from '../api/suporte';
import type { DemandaDoUsuario, DetalheUsuario } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { BadgeFaixa, Tendencia } from '../componentes/Faixa';
import { GraficoSaude } from '../componentes/GraficoSaude';
import { PorQue } from '../componentes/PorQue';
import { FormUsuario } from '../componentes/cadastro/FormUsuario';
import { duracao } from '../componentes/formato';
import { BarrasRanking, GraficoLinha } from '../componentes/graficos';
import { estiloGravidade, nomeGravidade } from '../componentes/gravidade';
import { SeloOrigem, SeloPrioridade } from '../componentes/suporte/comum';
import { ItemLancamento } from './Lancar';
import { Grafico } from './Registradora';
import { Numero } from './suporte/Fila';

const data = (v: string) => new Date(v).toLocaleDateString('pt-BR');
const diaMes = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const fmt = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const VINCULO = {
  pediu: 'Foi quem pediu',
  ticket: 'Pelo ticket dela',
  conversa: 'Conversa com ela',
  participou: 'Falou na conversa',
} as const;
const SITUACAO_TICKET = {
  aberto: 'Aberto',
  aguardando_cliente: 'Aguardando cliente',
  resolvido: 'Resolvido',
  cancelado: 'Cancelado',
} as const;
type Aba = 'demandas' | 'tickets' | 'atritos' | 'atendimentos' | 'anotacoes';

/** Uma pessoa do cliente: como ela está, sobre o que procura a gente e tudo que está ligado a ela. */
export function Usuario() {
  const admin = useAdmin();
  const { id = '' } = useParams();
  const [dias, setDias] = useState(84);
  const [editando, setEditando] = useState(false);
  const navegar = useNavigate();
  const { data: d, isLoading, error } = useUsuario(id, dias);
  if (isLoading) return <Carregando />;
  if (error || !d) return <Falha erro={error} />;
  const { usuario, saude, indicadores: i } = d;
  const razao = i.msgs_media_semana ? i.msgs_7d / i.msgs_media_semana : null;
  const lento =
    i.resposta_seg != null && i.resposta_empresa_seg != null && i.resposta_seg > i.resposta_empresa_seg + 60;
  const abertas = d.demandas.filter((x) => x.vinculo && x.status !== 'concluida').length;

  return (
    <>
      <nav className="suave">
        <Link to="/empresas">Empresas</Link> /{' '}
        <Link to={`/empresas/${usuario.empresa_id}`}>{usuario.empresa_nome}</Link> / {usuario.nome}
      </nav>
      <header className="cartao linha entre">
        <div>
          <h1>{usuario.nome}</h1>
          <span className="suave">
            {usuario.area ?? 'Sem time informado'} · {usuario.telefone ?? 'sem telefone'} ·{' '}
            {usuario.email ?? 'sem e-mail'}
          </span>
          <div className="suave" style={{ marginTop: 4 }}>
            {i.ultimo_contato
              ? `Último contato em ${diaMes(i.ultimo_contato)}`
              : 'Nenhum contato registrado pelo WhatsApp'}
            {i.parte_empresa_pct != null &&
              ` · ${i.parte_empresa_pct}% das mensagens da empresa em 30 dias são desta pessoa`}
          </div>
        </div>
        <div className="linha" style={{ gap: 20 }}>
          {saude && (
            <div className="linha" style={{ alignItems: 'baseline' }}>
              <span style={{ fontSize: 44, fontWeight: 700 }}>{saude.score ?? '—'}</span>
              <BadgeFaixa faixa={saude.faixa} />
              {saude.score !== null && <Tendencia valor={saude.tendencia_7d} />}
            </div>
          )}
          {admin && (
            <div className="linha" style={{ gap: 8 }}>
              <Link className="botao" to={`/lancar?empresa=${usuario.empresa_id}&aba=nota`}>
                Adicionar nota
              </Link>
              <Link className="botao primario" to={`/lancar?empresa=${usuario.empresa_id}&aba=atrito`}>
                Registrar atrito
              </Link>
              <button type="button" className="botao" onClick={() => setEditando(true)}>
                Editar usuário
              </button>
            </div>
          )}
        </div>
      </header>
      {editando && (
        <FormUsuario
          usuario={usuario}
          aoFechar={() => setEditando(false)}
          aoExcluir={(empresaId) => navegar(`/empresas/${empresaId}`)}
        />
      )}

      <section className="grade" style={{ ['--min' as string]: '140px' }}>
        <Numero
          rotulo="Mensagens em 7 dias"
          valor={i.msgs_7d}
          tom={razao != null && razao >= 1.2 ? 'tom-r' : 'tom-cinza'}
          nota={razao == null ? 'sem média para comparar' : `${fmt(razao)}× a média da pessoa`}
        />
        <Numero
          rotulo="1ª resposta (30 dias)"
          valor={duracao(i.resposta_seg)}
          tom={i.resposta_seg == null ? 'tom-cinza' : lento ? 'tom-r' : 'tom-g'}
          nota={
            i.resposta_empresa_seg == null
              ? 'sem atendimento no período'
              : `na empresa: ${duracao(i.resposta_empresa_seg)}`
          }
        />
        <Numero
          rotulo="Demandas abertas"
          valor={abertas}
          tom={abertas ? 'tom-a' : 'tom-cinza'}
          nota="ligadas a esta pessoa"
        />
        <Numero
          rotulo="Tickets SUP abertos"
          valor={i.sup_abertos}
          tom={i.sup_abertos ? 'tom-a' : 'tom-cinza'}
          nota={`${i.sup_total} no histórico`}
        />
        <Numero
          rotulo="Atritos em aberto"
          valor={i.atritos_ativos}
          tom={i.atritos_ativos ? 'tom-r' : 'tom-cinza'}
          nota={`${i.elogios_60d} elogio${i.elogios_60d === 1 ? '' : 's'} em 60 dias`}
        />
      </section>

      <section className="grade" style={{ ['--min' as string]: '380px' }}>
        <GraficoSaude pontos={d.historico} dias={dias} aoMudar={setDias} />
        {saude ? <PorQue saude={saude} /> : <div className="cartao suave">Score ainda não calculado.</div>}
      </section>

      <section className="grade" style={{ ['--min' as string]: '380px' }}>
        <Grafico titulo="Mensagens por semana" nota="O que a pessoa escreveu no WhatsApp, em 12 semanas">
          <GraficoLinha
            rotulo="Mensagens por semana"
            altura={200}
            pontos={d.semanas.map((s) => ({
              nome: diaMes(s.semana),
              valor: s.mensagens,
              nota: s.tickets ? `${s.tickets} ticket${s.tickets === 1 ? '' : 's'} na semana` : undefined,
            }))}
            valor={(v) => `${fmt(v)} mensage${v === 1 ? 'm' : 'ns'}`}
            eixo={fmt}
          />
        </Grafico>
        <Grafico titulo="Sobre o que procura a gente" nota="Atendimentos e tickets dos últimos 90 dias">
          <BarrasRanking
            vazio="Nenhum motivo classificado no período."
            itens={d.motivos.map((m) => ({
              id: m.codigo,
              nome: m.nome,
              valor: m.vezes,
              texto: String(m.vezes),
            }))}
          />
        </Grafico>
      </section>

      <Ligados d={d} />
    </>
  );
}

function Ligados({ d }: { d: DetalheUsuario }) {
  const [aba, setAba] = useState<Aba>('demandas');
  const dela = d.demandas.filter((x) => x.vinculo);
  const daEmpresa = d.demandas.filter((x) => !x.vinculo && x.status !== 'concluida');
  const abas: [Aba, string, number][] = [
    ['demandas', 'Demandas', dela.length],
    ['tickets', 'Tickets (Jira)', d.tickets.length],
    ['atritos', 'Atritos', d.atritos.length],
    ['atendimentos', 'Atendimentos', d.atendimentos.length],
    ['anotacoes', 'Notas e elogios', d.anotacoes.length],
  ];
  return (
    <section className="cartao" style={{ padding: 0 }}>
      <div className="abas" role="tablist" style={{ padding: '0 16px' }}>
        {abas.map(([a, nome, n]) => (
          <button key={a} type="button" role="tab" aria-selected={aba === a} onClick={() => setAba(a)}>
            {nome} ({n})
          </button>
        ))}
      </div>
      <div className="lista-simples" style={{ padding: '12px 24px 20px' }}>
        {aba === 'demandas' && (
          <>
            <Lista vazio="Nenhuma demanda ligada a esta pessoa nos últimos 90 dias." itens={dela}>
              {(x) => <LinhaDemanda key={x.id} x={x} />}
            </Lista>
            {daEmpresa.length > 0 && (
              <details>
                <summary className="resumo-link">
                  Outras {daEmpresa.length} abertas de {d.usuario.empresa_nome}, sem ligação com esta pessoa
                </summary>
                {daEmpresa.map((x) => (
                  <LinhaDemanda key={x.id} x={x} />
                ))}
              </details>
            )}
          </>
        )}
        {aba === 'tickets' && (
          <Lista vazio="Nenhum ticket aberto por esta pessoa." itens={d.tickets}>
            {(t) => (
              <article key={t.chave} className="linha-simples">
                <div className="linha-simples-texto">
                  <a href={linkJira(t.chave)} target="_blank" rel="noreferrer">
                    <strong>
                      {t.chave} · {t.resumo ?? 'Sem resumo'}
                    </strong>
                  </a>
                  <span className="suave">
                    {t.status_jira ?? SITUACAO_TICKET[t.status]} · prioridade{' '}
                    {ROTULO_PRIORIDADE[t.prioridade].toLowerCase()} · aberto em {data(t.criado_em)}
                    {t.resolvido_em ? ` · fechado em ${data(t.resolvido_em)}` : ''}
                    {t.dsmm_vinculados?.length ? ` · ${t.dsmm_vinculados.join(', ')}` : ''}
                  </span>
                </div>
                <span className={`etiqueta ${t.resolvido_em ? 'tom-g' : 'tom-a'}`}>
                  {SITUACAO_TICKET[t.status]}
                </span>
              </article>
            )}
          </Lista>
        )}
        {aba === 'atritos' && (
          <Lista vazio="Nenhum atrito registrado com esta pessoa." itens={d.atritos}>
            {(a) => (
              <article key={a.id} className="linha-simples">
                <div className="linha-simples-texto">
                  <strong>{a.titulo}</strong>
                  {a.descricao && <p>{a.descricao}</p>}
                  <span className="suave">
                    {data(a.ocorrido_em)} · {a.origem === 'grok' ? 'sugerido pelo Grok' : 'manual'} ·{' '}
                    {a.criado_por} · {a.resolvido_em ? `resolvido em ${data(a.resolvido_em)}` : 'em aberto'}
                  </span>
                </div>
                <span style={estiloGravidade(a.gravidade)}>{nomeGravidade(a.gravidade)}</span>
              </article>
            )}
          </Lista>
        )}
        {aba === 'atendimentos' && (
          <Lista vazio="Nenhum atendimento registrado." itens={d.atendimentos}>
            {(a) => (
              <article key={a.atendimento_ref} className="linha-simples">
                <div className="linha-simples-texto">
                  <strong>{a.motivo_nome ?? a.motivo ?? 'Sem motivo classificado'}</strong>
                  {a.resumo && <p>{a.resumo}</p>}
                  <span className="suave">
                    {new Date(a.inicio_em).toLocaleString('pt-BR', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}{' '}
                    · {a.mensagens_cliente} mensage{a.mensagens_cliente === 1 ? 'm' : 'ns'}
                    {a.primeira_resposta_seg != null
                      ? ` · respondido em ${duracao(a.primeira_resposta_seg)}`
                      : ''}
                  </span>
                </div>
              </article>
            )}
          </Lista>
        )}
        {aba === 'anotacoes' && (
          <Lista vazio="Nada anotado sobre esta pessoa." itens={d.anotacoes}>
            {(l) => <ItemLancamento key={`${l.tipo}-${l.id}`} l={l} />}
          </Lista>
        )}
      </div>
    </section>
  );
}

function Lista<T>({ itens, vazio, children }: { itens: T[]; vazio: string; children: (x: T) => ReactNode }) {
  return itens.length ? itens.map(children) : <p className="suave vazio">{vazio}</p>;
}

function LinhaDemanda({ x }: { x: DemandaDoUsuario }) {
  const fechada = x.status === 'concluida';
  return (
    <article className="linha-simples">
      <div className="linha-simples-texto">
        <Link to={`/suporte/demandas/${x.id}`}>
          <strong>{x.titulo}</strong>
        </Link>
        {x.resumo && <p>{x.resumo}</p>}
        <div className="linha" style={{ gap: 6 }}>
          <SeloOrigem origem={x.origem} />
          {x.vinculo && <span className="etiqueta tom-b">{VINCULO[x.vinculo]}</span>}
          {!fechada && <SeloPrioridade prioridade={x.prioridade} />}
          <span className="suave">
            {x.dono_nome ?? 'sem dono'}
            {x.ticket_chave ? ` · ${x.ticket_chave}` : ''}
            {x.dsmm_chave ? ` · ${x.dsmm_chave}` : ''} · há {idade(x.criado_em)}
          </span>
        </div>
      </div>
      <span className={`etiqueta ${fechada ? 'tom-g' : 'tom-a'}`}>{ROTULO_STATUS[x.status]}</span>
    </article>
  );
}
