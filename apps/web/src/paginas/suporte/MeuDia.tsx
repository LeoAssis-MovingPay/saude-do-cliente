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
  useSemResposta,
} from '../../api/suporte';
import { Carregando, Falha } from '../../componentes/Estado';
import {
  AvisoImpedimentos,
  Idade,
  SaudeRuim,
  SeloDsmm,
  SeloOrigem,
  SeloPrioridade,
  mensagemErro,
} from '../../componentes/suporte/comum';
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

/** Primeira tela de quem chega: o que mudou, o que é meu e o que está sem ninguém. */
export function MeuDia() {
  const eu = useEu();
  const minhas = useDemandas({
    dono: 'eu',
    status: ['em_andamento', 'aguardando_cliente', 'aguardando_dev'],
  });
  const semDono = useDemandas({ status: ['sem_dono'] });
  const espera = useSemResposta();
  const erro = minhas.error ?? semDono.error;

  // sem prazo fica no meio (2); aguardando outros vai para o fim, a não ser que o prazo tenha chegado
  const peso = (d: DemandaResumo) => {
    const p = prazo(d)?.ordem ?? 2;
    return p <= 1 ? p : d.status === 'em_andamento' ? p : p + 10;
  };
  const ordenadas = [...(minhas.data ?? [])].sort((a, b) => peso(a) - peso(b));

  return (
    <>
      <header>
        <span className="suave" style={{ fontSize: 13 }}>
          Suporte
        </span>
        <h1>Meu dia{eu.data ? `, ${eu.data.nome.split(' ')[0]}` : ''}</h1>
      </header>
      <AvisoImpedimentos />
      <Avisos />
      {minhas.isLoading || semDono.isLoading ? (
        <Carregando />
      ) : erro ? (
        <Falha erro={erro} />
      ) : (
        <div className="meu-dia">
          <section className="cartao lista-simples">
            <h2>Minhas ({ordenadas.length})</h2>
            {ordenadas.map((d) => (
              <LinhaDemanda key={d.id} d={d} />
            ))}
            {!ordenadas.length && <p className="suave vazio">Nada com você. Pegue uma das pendências.</p>}
          </section>
          <section className="cartao lista-simples">
            <h2>Pendências do suporte ({semDono.data?.length ?? 0})</h2>
            {semDono.data?.map((d) => (
              <LinhaDemanda key={d.id} d={d} pegar={eu.data?.id ?? undefined} />
            ))}
            {!semDono.data?.length && <p className="suave vazio">Nenhuma demanda sem dono.</p>}
          </section>
        </div>
      )}
      {espera.data && (
        <section className="cartao lista-simples">
          <div className="linha entre">
            <h2>Sem resposta ({espera.data.conversas.length})</h2>
            {espera.data.conversas.length > 5 && <Link to="/suporte/sem-resposta">Ver todas →</Link>}
          </div>
          <AvisoFoto em={espera.data.atualizado_em} />
          {espera.data.conversas.slice(0, 5).map((c) => (
            <LinhaConversa key={c.conversa_ref} c={c} />
          ))}
          {!espera.data.conversas.length && espera.data.atualizado_em && (
            <p className="suave vazio">Todo mundo respondido.</p>
          )}
        </section>
      )}
    </>
  );
}

function LinhaDemanda({ d, pegar }: { d: DemandaResumo; pegar?: string }) {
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
          {!pegar && d.status !== 'em_andamento' && (
            <span className="etiqueta tom-cinza">{ROTULO_STATUS[d.status]}</span>
          )}
        </div>
        {atualizar.error && <p className="erro">{mensagemErro(atualizar.error)}</p>}
      </div>
      <div className="linha linha-simples-acoes">
        <Idade desde={d.criado_em} rotulo="Aberta em" />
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
