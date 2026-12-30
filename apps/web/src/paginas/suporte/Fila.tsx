import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useEu } from '../../api/conta';
import {
  type DemandaResumo,
  type StatusDemanda,
  idade,
  useAtualizarDemanda,
  useDemandas,
  useResumoSuporte,
} from '../../api/suporte';
import { Carregando, Falha } from '../../componentes/Estado';
import {
  AvisoImpedimentos,
  CartaoDemanda,
  ModalNovaDemanda,
  mensagemErro,
} from '../../componentes/suporte/comum';

type Coluna = { id: StatusDemanda | 'bloqueada'; titulo: string; dica: string };

/** "Bloqueada" não é um status: é a demanda ligada a um impedimento aberto. Sai sozinha quando ele resolve. */
const COLUNAS: Coluna[] = [
  { id: 'sem_dono', titulo: 'Sem dono', dica: 'Ninguém pegou ainda. É a primeira coisa a zerar.' },
  { id: 'em_andamento', titulo: 'Em andamento', dica: 'Tem dono e está sendo feita.' },
  { id: 'aguardando_cliente', titulo: 'Aguardando cliente', dica: 'A bola está com o cliente.' },
  { id: 'aguardando_dev', titulo: 'Aguardando dev', dica: 'Depende de uma DSMM.' },
  { id: 'bloqueada', titulo: 'Bloqueada (interno)', dica: 'Travada por um impedimento da MovingPay.' },
  { id: 'concluida', titulo: 'Concluída', dica: 'Nada concluído nas últimas 24 horas.' },
];

const FILTROS = [
  { id: '', rotulo: 'Todas' },
  { id: 'eu', rotulo: 'Minhas' },
  { id: 'sem', rotulo: 'Sem dono' },
] as const;

function coluna(d: DemandaResumo): Coluna['id'] | null {
  if (d.status === 'triagem' || d.status === 'descartada') return null;
  if (d.bloqueada && d.status !== 'concluida') return 'bloqueada';
  return d.status;
}

/** Fila do Suporte: um quadro com tudo que está aberto, por situação. Arraste o card para mudar. */
export function Fila() {
  const [params, setParams] = useSearchParams();
  const navegar = useNavigate();
  const dono = params.get('dono') ?? '';
  const qUrl = params.get('q') ?? '';
  const [busca, setBusca] = useState(qUrl);
  const [nova, setNova] = useState(false);
  const [concluidas, setConcluidas] = useState(lerConcluidas);
  const [semana, setSemana] = useState(false);
  const [sobre, setSobre] = useState<string | null>(null);
  const eu = useEu();
  const resumo = useResumoSuporte();
  const atualizar = useAtualizarDemanda();
  const lista = useDemandas({ dono: dono || undefined, q: qUrl || undefined });

  const mudar = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: mudar lê os params atuais
  useEffect(() => {
    const t = setTimeout(() => {
      if (busca.trim() !== qUrl) mudar('q', busca.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [busca]);

  const soltar = (alvo: Coluna['id'], id: string) => {
    setSobre(null);
    const d = lista.data?.find((x) => x.id === id);
    if (!d || alvo === 'bloqueada' || coluna(d) === alvo) return;
    // pegar uma demanda sem dono arrastando para "Em andamento" faz de mim o dono
    const virarDono = alvo === 'em_andamento' && !d.dono_id && eu.data?.id;
    atualizar.mutate({ id, status: alvo, ...(virarDono ? { dono_id: eu.data?.id } : {}) });
  };

  const porColuna = new Map<Coluna['id'], DemandaResumo[]>(COLUNAS.map((c) => [c.id, []]));
  for (const d of lista.data ?? []) {
    const c = coluna(d);
    if (c) porColuna.get(c)?.push(d);
  }

  const fechadas = (porColuna.get('concluida') ?? []).sort((a, b) => fimDe(b) - fimDe(a));
  const deHoje = fechadas.filter((d) => Date.now() - fimDe(d) < DIA);
  porColuna.set('concluida', semana ? fechadas : deHoje);
  const mostrarConcluidas = (sim: boolean) => {
    setConcluidas(sim);
    try {
      localStorage.setItem('fila-concluidas', sim ? 'sim' : 'nao');
    } catch {
      // sem armazenamento: vale só até recarregar
    }
  };

  return (
    <>
      <header className="linha entre" style={{ alignItems: 'flex-end' }}>
        <div>
          <span className="suave" style={{ fontSize: 13 }}>
            Suporte · atualiza sozinho a cada 30 s
          </span>
          <h1>Fila</h1>
          <p className="suave" style={{ margin: '4px 0 0', maxWidth: 760 }}>
            Tudo que o time tem para fazer, de onde quer que tenha vindo (Slack, WhatsApp, Jira ou criado
            aqui). Arraste o card para mudar a situação; arrastar uma demanda sem dono para "Em andamento" faz
            de você o dono.
          </p>
        </div>
        <button type="button" className="botao primario" onClick={() => setNova(true)}>
          + Nova demanda
        </button>
      </header>

      <AvisoImpedimentos />

      <section className="grade" style={{ ['--min' as string]: '170px' }}>
        <Numero
          rotulo="Sem dono"
          valor={resumo.data?.sem_dono}
          tom={resumo.data?.sem_dono ? 'tom-a' : 'tom-cinza'}
        />
        <Numero rotulo="Minhas em aberto" valor={resumo.data?.minhas} tom="tom-b" />
        <Numero rotulo="Na triagem" valor={resumo.data?.triagem} tom="tom-roxo" para="/suporte/triagem" />
        <Numero
          rotulo="Bloqueadas (interno)"
          valor={resumo.data?.bloqueadas}
          tom={resumo.data?.bloqueadas ? 'tom-r' : 'tom-cinza'}
          para="/suporte/impedimentos"
        />
      </section>

      <div className="linha" style={{ gap: 10 }}>
        <div className="segmentado" role="group" aria-label="De quem">
          {FILTROS.map((f) => (
            <button key={f.id} type="button" aria-pressed={dono === f.id} onClick={() => mudar('dono', f.id)}>
              {f.rotulo}
            </button>
          ))}
        </div>
        <input
          className="campo"
          type="search"
          aria-label="Pesquisar demandas"
          placeholder="Pesquisar por título, empresa, ticket ou quem pediu"
          style={{ width: 'min(420px, 100%)' }}
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        {atualizar.error && <span className="erro">{mensagemErro(atualizar.error)}</span>}
      </div>

      {lista.isLoading ? (
        <Carregando />
      ) : lista.error ? (
        <Falha erro={lista.error} />
      ) : (
        <div className={`quadro${concluidas ? '' : ' sem-concluidas'}`} aria-label="Quadro de demandas">
          {COLUNAS.map((c) => {
            const itens = porColuna.get(c.id) ?? [];
            const fim = c.id === 'concluida';
            const recolhida = fim && !concluidas;
            return (
              <section
                key={c.id}
                className={`quadro-coluna ${c.id} ${sobre === c.id ? 'sobre' : ''} ${recolhida ? 'recolhida' : ''}`}
                aria-label={c.titulo}
                onDragOver={(e) => {
                  if (c.id === 'bloqueada') return;
                  e.preventDefault();
                  setSobre(c.id);
                }}
                onDragLeave={() => setSobre((s) => (s === c.id ? null : s))}
                onDrop={(e) => {
                  e.preventDefault();
                  soltar(c.id, e.dataTransfer.getData('text/demanda'));
                }}
              >
                {recolhida ? (
                  <button type="button" className="quadro-abrir" onClick={() => mostrarConcluidas(true)}>
                    <span className="quadro-total">{deHoje.length}</span>
                    <span>Concluída</span>
                  </button>
                ) : (
                  <>
                    <header title={fim ? undefined : c.dica}>
                      <h2>{c.titulo}</h2>
                      <span className="linha" style={{ gap: 8 }}>
                        {fim && (
                          <button
                            type="button"
                            className="botao-link"
                            onClick={() => mostrarConcluidas(false)}
                          >
                            Ocultar
                          </button>
                        )}
                        <span className="quadro-total">{itens.length}</span>
                      </span>
                    </header>
                    <div className="quadro-cards">
                      {itens.map((d) =>
                        fim ? (
                          <Concluida key={d.id} d={d} />
                        ) : (
                          <CartaoDemanda key={d.id} d={d} arrastavel={c.id !== 'bloqueada'} />
                        ),
                      )}
                      {!itens.length && <p className="quadro-vazio">{c.dica}</p>}
                    </div>
                    {fim && fechadas.length > deHoje.length && (
                      <button type="button" className="botao-link" onClick={() => setSemana(!semana)}>
                        {semana ? 'Só as últimas 24 horas' : `Ver as ${fechadas.length} dos últimos 7 dias`}
                      </button>
                    )}
                  </>
                )}
              </section>
            );
          })}
        </div>
      )}

      {nova && (
        <ModalNovaDemanda
          aoFechar={() => setNova(false)}
          aoCriar={(id) => navegar(`/suporte/demandas/${id}`)}
        />
      )}
    </>
  );
}

const DIA = 86_400_000;
const fimDe = (d: DemandaResumo) => new Date(d.concluida_em ?? d.status_desde ?? d.criado_em).getTime();
function lerConcluidas() {
  try {
    return localStorage.getItem('fila-concluidas') !== 'nao';
  } catch {
    return true;
  }
}

/** Já acabou: só o que ajuda a achar de novo. Arrastar de volta reabre. */
function Concluida({ d }: { d: DemandaResumo }) {
  return (
    <Link
      to={`/suporte/demandas/${d.id}`}
      className="demanda-concluida"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/demanda', d.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
    >
      <strong>{d.titulo}</strong>
      <span className="suave">
        {d.empresa_nome ?? d.solicitante ?? 'Sem empresa'} · {d.dono_nome ?? 'sem dono'} · há{' '}
        {idade(new Date(fimDe(d)).toISOString())}
      </span>
    </Link>
  );
}

export function Numero({
  rotulo,
  valor,
  tom,
  para,
  nota,
}: { rotulo: string; valor?: number | string; tom: string; para?: string; nota?: string }) {
  const navegar = useNavigate();
  const conteudo = (
    <>
      <span style={{ fontSize: 13 }}>{rotulo}</span>
      <strong>{valor ?? '–'}</strong>
      {nota && <small>{nota}</small>}
    </>
  );
  return para ? (
    <button type="button" className={`mini-kpi ${tom} mini-kpi-botao`} onClick={() => navegar(para)}>
      {conteudo}
    </button>
  ) : (
    <div className={`mini-kpi ${tom}`}>{conteudo}</div>
  );
}
