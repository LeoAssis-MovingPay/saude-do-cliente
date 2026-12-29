import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInicio } from '../api/consultas';
import type { Inicio } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { BadgeFaixa, Tendencia } from '../componentes/Faixa';
import { Icone, type NomeIcone } from '../componentes/Icone';
import { duracao } from '../componentes/formato';
import { nomeMotivo } from '../componentes/motivos';
import { SeloPrioridade } from '../componentes/tpv';

const DIAS = [
  { valor: 7, rotulo: '7 dias' },
  { valor: 30, rotulo: '30 dias' },
  { valor: 90, rotulo: '90 dias' },
];
const PERIODOS = [
  { valor: '4sem', rotulo: '4 sem' },
  { valor: '12sem', rotulo: '12 sem' },
  { valor: '6m', rotulo: '6 meses' },
  { valor: '12m', rotulo: '12 meses' },
];
const NOME_FAIXA: Record<string, string> = { risco: 'Risco', atencao: 'Atenção', saudavel: 'Saudável' };
const COR_FAIXA: Record<string, string> = {
  risco: 'var(--risco-solido)',
  atencao: '#f79009',
  saudavel: '#32d583',
};
const TEXTO_FAIXA: Record<string, string> = {
  risco: 'var(--vermelho-texto)',
  atencao: 'var(--amarelo-texto)',
  saudavel: 'var(--verde-texto)',
};
const ORDEM: Record<string, number> = { risco: 0, atencao: 1, saudavel: 2 };
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function semanaIso(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dia = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dia);
  const ano = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((+t - +ano) / 86_400_000 + 1) / 7);
}

/** Delta com seta e cor: `maiorEhMelhor` decide se subir é verde ou vermelho. */
function Delta({
  valor,
  maiorEhMelhor,
  formato = (v) => String(v),
  sufixo = 'vs. período anterior',
}: {
  valor: number | null;
  maiorEhMelhor: boolean;
  formato?: (v: number) => string;
  sufixo?: string;
}) {
  if (valor === null) return <span className="delta suave">sem base de comparação</span>;
  // sem mudança: não mostra nada (só aparece quando mudou)
  if (valor === 0) return null;
  const melhor = valor > 0 === maiorEhMelhor;
  return (
    <span className={`delta ${melhor ? 'melhor' : 'pior'}`}>
      {valor > 0 ? '↑' : '↓'} {formato(Math.abs(valor))} {sufixo}
    </span>
  );
}

function Kpi({
  icone,
  rotulo,
  valor,
  cor,
  rodape,
}: { icone: NomeIcone; rotulo: string; valor: ReactNode; cor?: string; rodape: ReactNode }) {
  return (
    <div className="cartao kpi">
      <span className="linha entre" style={{ flexWrap: 'nowrap' }}>
        <span className="rotulo">{rotulo}</span>
        <span className="kpi-icone">
          <Icone nome={icone} tamanho={16} />
        </span>
      </span>
      <span className="valor" style={{ color: cor }}>
        {valor}
      </span>
      {rodape}
    </div>
  );
}

function Segmentado<T extends string | number>({
  opcoes,
  valor,
  aoMudar,
  rotulo,
}: {
  opcoes: { valor: T; rotulo: string }[];
  valor: T;
  aoMudar: (v: T) => void;
  rotulo: string;
}) {
  return (
    <div className="segmentado" role="group" aria-label={rotulo}>
      {opcoes.map((o) => (
        <button key={o.valor} type="button" aria-pressed={valor === o.valor} onClick={() => aoMudar(o.valor)}>
          {o.rotulo}
        </button>
      ))}
    </div>
  );
}

function Vazio({ children }: { children: ReactNode }) {
  return (
    <p className="suave" style={{ margin: 0 }}>
      {children}
    </p>
  );
}

export function VisaoGeral() {
  const [dias, setDias] = useState(7);
  const [periodo, setPeriodo] = useState('12sem');
  const { data, isLoading, error, isFetching } = useInicio(dias, periodo);

  if (isLoading) return <Carregando />;
  if (error) return <Falha erro={error} />;
  if (!data) return null;
  const k = data.indicadores;
  const data_ = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const hoje = data_.charAt(0).toUpperCase() + data_.slice(1);

  return (
    <>
      <header className="linha entre" style={{ alignItems: 'flex-end' }}>
        <div>
          <span className="suave">{hoje}</span>
          <span className="suave"> · comparando com os {dias} dias anteriores</span>
          <h1>Visão geral</h1>
        </div>
        <div className="linha">
          <Segmentado opcoes={DIAS} valor={dias} aoMudar={setDias} rotulo="Período dos indicadores" />
        </div>
      </header>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 22, opacity: isFetching ? 0.75 : 1 }}>
        <section className="grade" style={{ ['--min' as string]: '190px' }} aria-label="Indicadores">
          <Kpi
            icone="pulso"
            rotulo="Saúde média da carteira"
            valor={k.saude_media.valor ?? '—'}
            rodape={<Delta valor={k.saude_media.delta} maiorEhMelhor />}
          />
          <Kpi
            icone="alerta"
            rotulo="Empresas em risco"
            cor="var(--risco)"
            valor={
              <>
                {k.em_risco.valor}{' '}
                <span style={{ fontSize: 15, color: 'var(--texto-3)', fontWeight: 500 }}>
                  de {k.em_risco.de}
                </span>
              </>
            }
            rodape={<Delta valor={k.em_risco.delta} maiorEhMelhor={false} />}
          />
          <Kpi
            icone="mensagem"
            rotulo="1ª resposta · WhatsApp"
            valor={duracao(k.resposta_whatsapp.media_seg)}
            rodape={
              k.resposta_whatsapp.media_seg === null ? (
                <span className="delta suave">sem atendimentos no período</span>
              ) : (
                <span className="delta suave">
                  <Delta
                    valor={k.resposta_whatsapp.delta_seg}
                    maiorEhMelhor={false}
                    formato={duracao}
                    sufixo=""
                  />
                  {k.resposta_whatsapp.p80_seg !== null && ` · p80 ${duracao(k.resposta_whatsapp.p80_seg)}`}
                </span>
              )
            }
          />
          <Kpi
            icone="ticket"
            rotulo="1ª resposta · Jira"
            valor={duracao(k.resposta_jira.media_seg)}
            rodape={
              <span className="delta suave">
                {k.resposta_jira.media_seg !== null && (
                  <Delta
                    valor={k.resposta_jira.delta_seg}
                    maiorEhMelhor={false}
                    formato={duracao}
                    sufixo=""
                  />
                )}
                {k.resposta_jira.media_seg !== null && ' · '}
                {k.tickets_abertos} aberto(s)
              </span>
            }
          />
          <Link
            to="/sugestoes"
            className="cartao kpi"
            style={{
              textDecoration: 'none',
              color: 'inherit',
              background: 'var(--amarelo-suave)',
              borderColor: 'var(--amarelo-borda)',
            }}
          >
            <span className="linha entre" style={{ flexWrap: 'nowrap' }}>
              <span className="rotulo" style={{ color: 'var(--amarelo-texto)' }}>
                Sugestões do Grok pendentes
              </span>
              <span
                className="kpi-icone"
                style={{ background: 'var(--amarelo-fundo)', color: 'var(--amarelo-texto)' }}
              >
                <Icone nome="grok" tamanho={16} />
              </span>
            </span>
            <span className="valor" style={{ color: 'var(--amarelo-texto)' }}>
              {k.sugestoes_pendentes}
            </span>
            <span className="delta" style={{ color: 'var(--amarelo-texto)' }}>
              Revisar agora →
            </span>
          </Link>
        </section>

        {k.empresas.com_dados < k.empresas.total && (
          <p className="suave" style={{ margin: '-8px 0 0' }}>
            {k.empresas.com_dados} de {k.empresas.total} empresas ativas têm dados para medir. As outras
            aparecem como “Sem dados” até chegar a primeira mensagem, ticket ou atrito.{' '}
            {k.pendencias_entrada > 0 && (
              <Link to="/entrada">{k.pendencias_entrada} pendência(s) de cadastro esperando você.</Link>
            )}
          </p>
        )}

        <section className="grade" style={{ ['--min' as string]: '420px' }}>
          <Evolucao dados={data.evolucao} periodo={periodo} aoMudar={setPeriodo} />
          <Distribuicao faixas={k.faixas} mudancas={data.mudancas} dias={dias} />
        </section>

        <section className="grade" style={{ ['--min' as string]: '320px' }}>
          <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="linha entre">
              <h2>Resumo da semana</h2>
              <span
                className="etiqueta"
                style={{ background: 'var(--superficie-3)', color: 'var(--texto-3)', fontWeight: 500 }}
              >
                Texto do Grok · números do painel
              </span>
            </div>
            {data.resumo ? (
              <>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.65, color: 'var(--texto-2)' }}>
                  {data.resumo.resumo}
                </p>
                <span className="suave" style={{ fontSize: 12 }}>
                  Semana de {new Date(`${data.resumo.semana}T12:00:00`).toLocaleDateString('pt-BR')}
                </span>
              </>
            ) : (
              <Vazio>O Grok ainda não mandou o resumo da semana.</Vazio>
            )}
            <div className="linha" style={{ gap: 8 }}>
              {data.mudancas
                .filter((m) => (ORDEM[m.faixa] ?? 0) < (ORDEM[m.faixa_anterior ?? ''] ?? 0))
                .slice(0, 2)
                .map((m) => (
                  <span key={m.id} className="etiqueta tom-r" style={{ fontWeight: 500, fontSize: 12 }}>
                    {m.nome} caiu para {NOME_FAIXA[m.faixa]}
                  </span>
                ))}
              {data.motivos[0] && (
                <span className="etiqueta tom-a" style={{ fontWeight: 500, fontSize: 12 }}>
                  Mais recorrente: {nomeMotivo(data.motivos[0].codigo, data.motivos[0].descricao)}
                </span>
              )}
            </div>
          </article>

          <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2>Motivos mais recorrentes</h2>
            {data.motivos.length === 0 && <Vazio>Aparece quando o Grok classificar os atendimentos.</Vazio>}
            {data.motivos.map((m) => (
              <div key={m.codigo} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="linha entre" style={{ fontSize: 13, flexWrap: 'nowrap' }}>
                  <span title={m.descricao ?? m.codigo} className="corta" style={{ minWidth: 0 }}>
                    {nomeMotivo(m.codigo, m.descricao)}
                  </span>
                  <span className="suave">{m.n}</span>
                </div>
                <div style={{ height: 8, background: 'var(--superficie-3)', borderRadius: 4 }}>
                  <div
                    style={{
                      height: 8,
                      borderRadius: 4,
                      background: 'var(--primaria-solida)',
                      width: `${Math.round((m.n / (data.motivos[0]?.n || 1)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </article>

          <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h2 style={{ marginBottom: 6 }}>Quem mais acionou o suporte</h2>
            {data.volume.length === 0 && <Vazio>Nenhuma mensagem ou ticket no período.</Vazio>}
            {data.volume.map((v) => (
              <Link
                key={v.id}
                to={`/empresas/${v.id}`}
                className="linha entre"
                style={{
                  minHeight: 40,
                  borderBottom: '1px solid var(--borda)',
                  textDecoration: 'none',
                  color: 'inherit',
                  fontSize: 13,
                  flexWrap: 'nowrap',
                }}
              >
                <span style={{ fontWeight: 500 }}>{v.nome}</span>
                <span className="suave" style={{ whiteSpace: 'nowrap' }}>
                  {v.mensagens} msgs · {v.tickets} tickets
                </span>
              </Link>
            ))}
          </article>
        </section>

        <PrecisamDeAtencao itens={data.atencao} dias={dias} />
        <Destaques dados={data.destaques} dias={dias} />
      </div>
    </>
  );
}

function Evolucao({
  dados,
  periodo,
  aoMudar,
}: { dados: Inicio['evolucao']; periodo: string; aoMudar: (p: string) => void }) {
  const rotulo = (iso: string) => {
    const d = new Date(`${iso}T12:00:00`);
    return dados.unidade === 'mes' ? MESES[d.getMonth()] : `S${semanaIso(d)}`;
  };
  const cor = (v: number) => (v < 50 ? COR_FAIXA.risco : v < 75 ? COR_FAIXA.atencao : COR_FAIXA.saudavel);
  const temDados = dados.pontos.some((p) => p.media !== null);
  return (
    <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="linha entre">
        <div>
          <h2>Evolução da saúde da carteira</h2>
          <span className="suave" style={{ fontSize: 12 }}>
            Média do score das empresas com dados, em cada {dados.unidade === 'mes' ? 'mês' : 'semana'}
          </span>
        </div>
        <Segmentado opcoes={PERIODOS} valor={periodo} aoMudar={aoMudar} rotulo="Período do gráfico" />
      </div>
      {!temDados ? (
        <Vazio>O gráfico começa a se formar com os cálculos diários de saúde.</Vazio>
      ) : (
        <>
          <div className="barras" role="img" aria-label="Gráfico de barras da saúde média por período">
            <div className="guia" style={{ bottom: 105, borderColor: 'var(--verde-borda)' }}>
              <span>75</span>
            </div>
            <div className="guia" style={{ bottom: 70, borderColor: 'var(--amarelo-borda)' }}>
              <span>50</span>
            </div>
            <div className="colunas">
              {dados.pontos.map((p) => (
                <div
                  key={p.inicio}
                  className="coluna"
                  title={`${rotulo(p.inicio)}: ${p.media ?? 'sem dados'}`}
                >
                  {p.media ?? ''}
                  <div
                    style={{
                      height: p.media === null ? 0 : Math.round(p.media * 1.4),
                      background: p.media === null ? 'transparent' : cor(p.media),
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="eixo-periodos">
            {dados.pontos.map((p) => (
              <span key={p.inicio} className="suave">
                {rotulo(p.inicio)}
              </span>
            ))}
          </div>
        </>
      )}
      <div className="linha suave" style={{ fontSize: 12, gap: 16 }}>
        <span className="legenda">
          <i style={{ background: COR_FAIXA.risco }} />
          Risco (0–49)
        </span>
        <span className="legenda">
          <i style={{ background: COR_FAIXA.atencao }} />
          Atenção (50–74)
        </span>
        <span className="legenda">
          <i style={{ background: COR_FAIXA.saudavel }} />
          Saudável (75–100)
        </span>
        <Link to="/sobre" style={{ marginLeft: 'auto' }}>
          Como o score é calculado
        </Link>
      </div>
    </article>
  );
}

function Distribuicao({
  faixas,
  mudancas,
  dias,
}: { faixas: Record<string, number>; mudancas: Inicio['mudancas']; dias: number }) {
  const ordem = ['risco', 'atencao', 'saudavel'] as const;
  const semDados = faixas.sem_dados ?? 0;
  const comDados = ordem.reduce((s, f) => s + (faixas[f] ?? 0), 0);
  return (
    <article className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <h2>Distribuição por faixa</h2>
      <div
        role="img"
        aria-label={ordem.map((f) => `${faixas[f] ?? 0} ${NOME_FAIXA[f]}`).join(', ')}
        style={{
          display: 'flex',
          height: 14,
          borderRadius: 7,
          overflow: 'hidden',
          gap: 2,
          background: 'var(--superficie-3)',
        }}
      >
        {comDados > 0 &&
          ordem.map((f) =>
            faixas[f] ? <div key={f} style={{ flex: faixas[f], background: COR_FAIXA[f] }} /> : null,
          )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
        {ordem.map((f) => (
          <Link
            key={f}
            to={`/empresas?faixa=${f}`}
            style={{ display: 'flex', flexDirection: 'column', gap: 2, textDecoration: 'none' }}
          >
            <span style={{ fontSize: 24, fontWeight: 700, color: TEXTO_FAIXA[f] }}>{faixas[f] ?? 0}</span>
            <span className="suave" style={{ fontSize: 12 }}>
              {NOME_FAIXA[f]}
            </span>
          </Link>
        ))}
        <Link
          to="/empresas?faixa=sem_dados"
          style={{ display: 'flex', flexDirection: 'column', gap: 2, textDecoration: 'none' }}
        >
          <span style={{ fontSize: 24, fontWeight: 700, color: 'var(--texto-3)' }}>{semDados}</span>
          <span className="suave" style={{ fontSize: 12 }}>
            Sem dados
          </span>
        </Link>
      </div>
      <div
        style={{
          borderTop: '1px solid var(--borda)',
          paddingTop: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 600 }}>Mudaram de faixa nos últimos {dias} dias</span>
        {mudancas.length === 0 && <Vazio>Nenhuma mudança no período.</Vazio>}
        {mudancas.slice(0, 5).map((m) => {
          const caiu = (ORDEM[m.faixa] ?? 0) < (ORDEM[m.faixa_anterior ?? ''] ?? 0);
          return (
            <Link
              key={m.id}
              to={`/empresas/${m.id}`}
              className="linha entre"
              style={{ fontSize: 13, textDecoration: 'none', color: 'inherit', flexWrap: 'nowrap' }}
            >
              <span>{m.nome}</span>
              <span
                style={{
                  color: caiu ? 'var(--vermelho-texto)' : 'var(--verde-texto)',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                {NOME_FAIXA[m.faixa_anterior ?? ''] ?? m.faixa_anterior} → {NOME_FAIXA[m.faixa] ?? m.faixa}
              </span>
            </Link>
          );
        })}
      </div>
    </article>
  );
}

function PrecisamDeAtencao({ itens, dias }: { itens: Inicio['atencao']; dias: number }) {
  return (
    <section className="cartao" style={{ padding: 0 }}>
      <div className="linha entre" style={{ padding: '16px 24px', borderBottom: '1px solid var(--borda)' }}>
        <div>
          <h2>Precisam de atenção</h2>
          <span className="suave" style={{ fontSize: 12 }}>
            As 5 de maior prioridade: saúde baixa pesando mais em quem mais usa o sistema
          </span>
        </div>
        <Link to="/empresas">Ver todas as empresas →</Link>
      </div>
      {itens.length === 0 ? (
        <div style={{ padding: '16px 24px' }}>
          <Vazio>Nenhuma empresa com dados ainda.</Vazio>
        </div>
      ) : (
        <div className="rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>Empresa</th>
                <th>Prioridade</th>
                <th>Saúde</th>
                <th>Tendência</th>
                <th>Msgs ({dias}d)</th>
                <th>Tickets abertos</th>
                <th>1ª resposta</th>
                <th>Motivo principal</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((e) => (
                <tr key={e.id} className="clicavel">
                  <td>
                    <Link to={`/empresas/${e.id}`} style={{ fontWeight: 600, color: 'inherit' }}>
                      {e.nome}
                    </Link>
                  </td>
                  <td>
                    <SeloPrioridade tpv={e.tpv} />
                    {e.tpv?.nivel && (
                      <div className="suave" style={{ fontSize: 12, marginTop: 4 }}>
                        TPV nível {e.tpv.nivel.letra}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className="linha" style={{ gap: 8, flexWrap: 'nowrap' }}>
                      <strong style={{ fontSize: 16 }}>{e.score}</strong>
                      <BadgeFaixa faixa={e.faixa} />
                    </span>
                  </td>
                  <td>
                    <Tendencia valor={e.tendencia_7d} />
                  </td>
                  <td>{e.mensagens}</td>
                  <td>{e.tickets_abertos}</td>
                  <td>{duracao(e.resposta_seg)}</td>
                  <td>{nomeMotivo(e.motivo_principal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const ICONE_DESTAQUE: Record<string, NomeIcone> = {
  atrito: 'alerta',
  ticket_resolvido: 'check',
  caiu_faixa: 'desce',
  subiu_faixa: 'sobe',
  sugestao: 'pergunta',
  ajuste: 'estrela',
};

function tomDestaque(d: Inicio['destaques']['itens'][number]) {
  if (d.tipo === 'atrito') return d.gravidade === 'alta' ? 'tom-r' : 'tom-a';
  if (d.tipo === 'ticket_resolvido' || d.tipo === 'subiu_faixa') return 'tom-g';
  if (d.tipo === 'caiu_faixa') return 'tom-r';
  if (d.tipo === 'sugestao') return 'tom-a';
  return d.rotulo === 'Elogio' ? 'tom-g' : 'tom-b';
}

const ALTURA = 108; // card (96) + espaço (12)

/** Carrossel vertical: passa sozinho a cada 3 s, para com o mouse em cima ou no botão Pausar. */
function Destaques({ dados, dias }: { dados: Inicio['destaques']; dias: number }) {
  const itens = dados.itens;
  const n = itens.length;
  const rola = n > 3;
  const [idx, setIdx] = useState(0);
  const [animar, setAnimar] = useState(true);
  const [pausado, setPausado] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );
  const [sobre, setSobre] = useState(false);
  const salto = useRef<ReturnType<typeof setTimeout>>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: recomeça do topo quando a lista muda
  useEffect(() => setIdx(0), [n, dias]);
  useEffect(() => () => clearTimeout(salto.current), []);

  const idxRef = useRef(idx);
  idxRef.current = idx;
  const mover = (passo: 1 | -1) => {
    if (!rola) return;
    clearTimeout(salto.current);
    const i = idxRef.current;
    // nas pontas, pula sem animar para a cópia do outro lado e segue animando: o giro parece contínuo
    if ((passo > 0 && i >= n) || (passo < 0 && i <= 0)) {
      setAnimar(false);
      setIdx(passo > 0 ? 0 : n);
      salto.current = setTimeout(() => {
        setAnimar(true);
        setIdx(passo > 0 ? 1 : n - 1);
      }, 50);
      return;
    }
    setAnimar(true);
    setIdx(i + passo);
  };
  const moverRef = useRef(mover);
  moverRef.current = mover;

  const parado = pausado || sobre || !rola;
  useEffect(() => {
    if (parado) return;
    const t = setInterval(() => moverRef.current(1), 3000);
    return () => clearInterval(t);
  }, [parado]);

  const lista = rola ? [...itens, ...itens.slice(0, 3)] : itens;
  const r = dados.resumo;

  return (
    <section className="cartao" style={{ padding: 0 }} aria-label="Destaques do período">
      <div className="linha entre" style={{ padding: '16px 24px', borderBottom: '1px solid var(--borda)' }}>
        <div>
          <div className="linha" style={{ gap: 10 }}>
            <h2>Destaques do período</h2>
            {rola && (
              <span
                className="linha"
                style={{
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 600,
                  color: parado ? 'var(--texto-3)' : 'var(--verde-texto)',
                }}
              >
                <span
                  className="ao-vivo"
                  style={{ background: parado ? 'var(--neutro-solido)' : '#12b76a' }}
                />
                {parado ? 'Pausado' : 'Ao vivo'}
              </span>
            )}
          </div>
          <span className="suave" style={{ fontSize: 12 }}>
            Atritos, tickets importantes resolvidos, mudanças de faixa e sugestões · últimos {dias} dias
          </span>
        </div>
        {rola && (
          <div className="linha" style={{ gap: 10 }}>
            <span className="suave">
              {(idx % n) + 1} de {n}
            </span>
            <button
              type="button"
              className="botao botao-icone"
              aria-label="Destaque anterior"
              onClick={() => mover(-1)}
            >
              <Icone nome="cima" tamanho={16} />
            </button>
            <button
              type="button"
              className="botao botao-icone"
              aria-label="Próximo destaque"
              onClick={() => mover(1)}
            >
              <Icone nome="baixo" tamanho={16} />
            </button>
            <button type="button" className="botao" onClick={() => setPausado((p) => !p)}>
              {pausado ? 'Retomar' : 'Pausar'}
            </button>
          </div>
        )}
      </div>
      <div className="linha" style={{ gap: 20, padding: '20px 24px', alignItems: 'flex-start' }}>
        <div
          className="carrossel"
          style={{
            flex: '999 1 520px',
            minWidth: 0,
            height: rola ? undefined : 'auto',
            maskImage: rola ? undefined : 'none',
          }}
          onMouseEnter={() => setSobre(true)}
          onMouseLeave={() => setSobre(false)}
          onFocus={() => setSobre(true)}
          onBlur={() => setSobre(false)}
        >
          {n === 0 && <Vazio>Nada de importante no período.</Vazio>}
          <div
            className="trilho"
            style={{
              transform: `translateY(-${idx * ALTURA}px)`,
              transition: animar ? 'transform .7s cubic-bezier(.4,0,.2,1)' : 'none',
            }}
          >
            {lista.map((d, i) => (
              <Link
                // biome-ignore lint/suspicious/noArrayIndexKey: as cópias do início do carrossel repetem o item
                key={i}
                to={d.tipo === 'sugestao' ? '/sugestoes' : d.empresa_id ? `/empresas/${d.empresa_id}` : '/'}
                className="destaque"
                tabIndex={i >= n ? -1 : undefined}
                aria-hidden={i >= n ? true : undefined}
              >
                <span className={`icone ${tomDestaque(d)}`}>
                  <Icone nome={ICONE_DESTAQUE[d.tipo] ?? 'pulso'} tamanho={20} />
                </span>
                <span className="texto">
                  <span className="linha" style={{ gap: 8, flexWrap: 'nowrap' }}>
                    <span className={`etiqueta ${tomDestaque(d)}`}>{d.rotulo}</span>
                    <span className="suave corta" style={{ fontSize: 12 }}>
                      {d.empresa ?? ''}
                    </span>
                  </span>
                  <span className="corta" style={{ fontSize: 14, fontWeight: 600 }}>
                    {d.titulo}
                  </span>
                  <span className="suave corta">{d.descricao ?? ''}</span>
                </span>
                <span className="suave" style={{ fontSize: 12, alignSelf: 'start', whiteSpace: 'nowrap' }}>
                  {new Date(d.quando).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                </span>
              </Link>
            ))}
          </div>
        </div>
        <aside
          aria-label="Resumo dos destaques"
          style={{
            flex: '1 1 220px',
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 12,
          }}
        >
          <div className="mini-kpi" style={{ background: 'var(--vermelho-suave)' }}>
            <strong style={{ color: 'var(--vermelho-texto)' }}>{r.atritos_novos}</strong>
            <span style={{ fontSize: 12, color: 'var(--vermelho-texto)' }}>atritos novos</span>
          </div>
          <div className="mini-kpi" style={{ background: 'var(--verde-suave)' }}>
            <strong style={{ color: 'var(--verde-texto)' }}>{r.criticos_resolvidos}</strong>
            <span style={{ fontSize: 12, color: 'var(--verde-texto)' }}>críticos resolvidos</span>
          </div>
          <div className="mini-kpi" style={{ background: 'var(--amarelo-suave)' }}>
            <strong style={{ color: 'var(--amarelo-texto)' }}>{r.mudancas_de_faixa}</strong>
            <span style={{ fontSize: 12, color: 'var(--amarelo-texto)' }}>mudanças de faixa</span>
          </div>
          <div className="mini-kpi" style={{ background: 'var(--azul-suave)' }}>
            <strong style={{ color: 'var(--azul-texto)' }}>{r.sugestoes}</strong>
            <span style={{ fontSize: 12, color: 'var(--azul-texto)' }}>sugestões de atrito</span>
          </div>
          {rola && (
            <span className="suave" style={{ gridColumn: '1 / -1', fontSize: 12, lineHeight: 1.5 }}>
              Passa sozinho a cada 3 segundos e para quando o mouse está em cima.
            </span>
          )}
        </aside>
      </div>
    </section>
  );
}
