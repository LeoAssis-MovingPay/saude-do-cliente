import { type CSSProperties, type ReactNode, useState } from 'react';

/** Cores dos gráficos (testadas para daltonismo). Azul = o dado; vermelho = o que está parado ou caiu. */
export const COR = { dado: 'var(--dado)', ruim: 'var(--dado-ruim)' };
/** Do maior nível para o menor: um azul só, do escuro para o claro. */
export const RAMPA: [string, string][] = [
  ['#0f4a96', '#fff'],
  ['#1b64be', '#fff'],
  ['#257de0', '#fff'],
  ['#519ced', '#101828'],
  ['#84b9f3', '#101828'],
];
export const corDaRampa = (i: number) => RAMPA[Math.min(i, RAMPA.length - 1)] as [string, string];

/** Quatro divisões redondas que cabem o maior valor. */
function escala(maior: number) {
  const m = maior > 0 ? maior : 1;
  const base = 10 ** Math.floor(Math.log10(m));
  const passo = [0.25, 0.5, 0.75, 1, 2, 2.5].map((k) => k * base).find((p) => p * 4 >= m * 1.02) ?? base * 5;
  return { topo: passo * 4, marcas: [0, 1, 2, 3, 4].map((k) => k * passo) };
}

function Eixo({ marcas, topo, texto }: { marcas: number[]; topo: number; texto: (v: number) => string }) {
  return (
    <div className="graf-eixo" aria-hidden="true">
      {marcas.map((m) => (
        <span key={m} style={{ bottom: `${(m / topo) * 100}%` }}>
          {texto(m)}
        </span>
      ))}
    </div>
  );
}
function Grade({ marcas, topo }: { marcas: number[]; topo: number }) {
  return (
    <>
      {marcas.map((m) => (
        <i
          key={m}
          className={m === 0 ? 'graf-base' : 'graf-linha'}
          style={{ bottom: `${(m / topo) * 100}%` }}
        />
      ))}
    </>
  );
}
/** Meses (3 letras) cabem todos; datas, só até 7, contando do último para trás. */
const curtos = (xs: { nome: string }[]) => xs.every((x) => x.nome.length <= 3);
const mostraNome = (xs: { nome: string }[], i: number) =>
  curtos(xs) || (xs.length - 1 - i) % Math.ceil(xs.length / 7) === 0;
/** O balão não pode sair pela borda do gráfico. */
const alinhar = (f: number) => (f > 0.8 ? '-100%' : f < 0.2 ? '0%' : '-50%');

/** Evolução de um número só (linha com área). Mês sem dado abre um buraco na linha. */
export function GraficoLinha({
  pontos,
  valor,
  eixo,
  rotulo,
  altura = 220,
  teto,
}: {
  pontos: { nome: string; valor: number | null; nota?: string }[];
  valor: (v: number) => string;
  eixo: (v: number) => string;
  rotulo: string;
  altura?: number;
  /** Topo fixo do eixo (100 para porcentagem). */
  teto?: number;
}) {
  const [aberto, setAberto] = useState<number | null>(null);
  const { topo, marcas } = teto
    ? { topo: teto, marcas: [0, 1, 2, 3, 4].map((k) => (k * teto) / 4) }
    : escala(Math.max(0, ...pontos.map((p) => p.valor ?? 0)));
  const x = (i: number) => (pontos.length < 2 ? 0 : i / (pontos.length - 1));
  const y = (v: number) => 1 - v / topo;
  const trechos: { i: number; v: number }[][] = [];
  pontos.forEach((p, i) => {
    if (p.valor == null) return;
    const ultimo = trechos.at(-1);
    if (ultimo && ultimo.at(-1)?.i === i - 1) ultimo.push({ i, v: p.valor });
    else trechos.push([{ i, v: p.valor }]);
  });
  const linha = (t: { i: number; v: number }[]) =>
    t.map((p, k) => `${k ? 'L' : 'M'}${(x(p.i) * 1000).toFixed(1)} ${(y(p.v) * 100).toFixed(2)}`).join(' ');
  const ultimo = pontos.reduce((a, p, i) => (p.valor == null ? a : i), -1);
  const foco = aberto != null && pontos[aberto]?.valor != null ? aberto : ultimo;
  const p = pontos[foco];
  const semDado = aberto != null && pontos[aberto]?.valor == null;
  return (
    <div className="graf" onMouseLeave={() => setAberto(null)}>
      <div className="graf-corpo" style={{ height: altura }}>
        <Eixo marcas={marcas} topo={topo} texto={eixo} />
        <div className="graf-area">
          <Grade marcas={marcas} topo={topo} />
          <svg
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={`${rotulo}: ${pontos.map((q) => `${q.nome} ${q.valor == null ? 'sem dado' : valor(q.valor)}`).join(', ')}`}
          >
            {trechos.map((t) => (
              <g key={t[0]?.i}>
                <path
                  d={`${linha(t)} L${x(t.at(-1)?.i ?? 0) * 1000} 100 L${x(t[0]?.i ?? 0) * 1000} 100 Z`}
                  fill={COR.dado}
                  fillOpacity={0.1}
                />
                <path
                  d={linha(t)}
                  fill="none"
                  stroke={COR.dado}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            ))}
          </svg>
          {p?.valor != null && !semDado && (
            <>
              {aberto != null && <i className="graf-guia" style={{ left: `${x(foco) * 100}%` }} />}
              <i className="graf-ponto" style={{ left: `${x(foco) * 100}%`, top: `${y(p.valor) * 100}%` }} />
              {aberto != null && (
                <div
                  className="graf-balao"
                  style={{
                    left: `${x(foco) * 100}%`,
                    top: `max(56px, ${y(p.valor) * 100}%)`,
                    transform: `translate(${alinhar(x(foco))}, calc(-100% - 12px))`,
                  }}
                >
                  <strong>{valor(p.valor)}</strong>
                  <span>
                    {p.nome}
                    {p.nota ? ` · ${p.nota}` : ''}
                  </span>
                </div>
              )}
            </>
          )}
          <div className="graf-alvos" style={{ gridTemplateColumns: `repeat(${pontos.length}, 1fr)` }}>
            {pontos.map((q, i) => (
              <div key={q.nome} onMouseEnter={() => setAberto(i)} />
            ))}
          </div>
        </div>
      </div>
      <div className={`graf-nomes ${curtos(pontos) ? 'curtos' : ''}`} aria-hidden="true">
        {pontos.map((q, i) => (
          <span key={q.nome} style={{ left: `${x(i) * 100}%` }}>
            {mostraNome(pontos, i) && q.nome}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Colunas com duas partes que somam o total do dia (o que deu certo embaixo, o que parou em cima). */
export function GraficoEmpilhado({
  dias,
  bom,
  ruim,
  altura = 200,
}: {
  dias: { nome: string; bom: number; ruim: number }[];
  bom: string;
  ruim: string;
  altura?: number;
}) {
  const [aberto, setAberto] = useState<number | null>(null);
  const n = (v: number) => v.toLocaleString('pt-BR');
  const { topo, marcas } = escala(Math.max(0, ...dias.map((d) => d.bom + d.ruim)));
  const alt = (v: number) => (v > 0 ? `max(2px, ${(v / topo) * 100}%)` : '0');
  return (
    <div className="graf">
      <div className="graf-legenda">
        <span>
          <i style={{ background: COR.dado }} />
          {bom}
        </span>
        <span>
          <i style={{ background: COR.ruim }} />
          {ruim}
        </span>
      </div>
      <div className="graf-corpo" style={{ height: altura }}>
        <Eixo marcas={marcas} topo={topo} texto={n} />
        <div className="graf-area" onMouseLeave={() => setAberto(null)}>
          <Grade marcas={marcas} topo={topo} />
          <div
            className="graf-colunas"
            role="img"
            aria-label={dias.map((d) => `${d.nome}: ${n(d.bom)} ${bom}, ${n(d.ruim)} ${ruim}`).join('; ')}
          >
            {dias.map((d, i) => (
              <div key={d.nome} onMouseEnter={() => setAberto(i)} className={aberto === i ? 'aberto' : ''}>
                <i style={{ height: alt(d.ruim), background: COR.ruim, borderRadius: '4px 4px 0 0' }} />
                <i
                  style={{
                    height: alt(d.bom),
                    background: COR.dado,
                    borderRadius: d.ruim ? 0 : '4px 4px 0 0',
                    marginTop: d.ruim && d.bom ? 2 : 0,
                  }}
                />
                {aberto === i && (
                  <div
                    className="graf-balao"
                    style={{
                      bottom: `min(calc(100% - 40px), ${((d.bom + d.ruim) / topo) * 100}%)`,
                      left: '50%',
                      transform: `translate(${alinhar(i / Math.max(1, dias.length - 1))}, -8px)`,
                    }}
                  >
                    <span>
                      <strong>{n(d.bom)}</strong> {bom.toLowerCase()}
                    </span>
                    <span>
                      <strong>{n(d.ruim)}</strong> {ruim.toLowerCase()}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="graf-dias" aria-hidden="true">
        {dias.map((d, i) => (
          <span key={d.nome}>{mostraNome(dias, i) && d.nome}</span>
        ))}
      </div>
    </div>
  );
}

/** Quem subiu (azul, à direita) e quem caiu (vermelho, à esquerda), na mesma escala. */
export function BarrasDeMudanca({
  itens,
}: { itens: { id: string; nome: string; valor: number; texto: string; dica: string }[] }) {
  const maior = Math.max(1, ...itens.map((i) => Math.abs(i.valor)));
  return (
    <div className="mudancas">
      {itens.map((i) => {
        const w = (Math.abs(i.valor) / maior) * 100;
        const estilo = { ['--w' as string]: `${Math.max(1, w)}%` } as CSSProperties;
        return (
          <div key={i.id} title={i.dica}>
            <span className="mudancas-nome">{i.nome}</span>
            <div className="mudancas-lado cai">
              {i.valor < 0 && (
                <>
                  <span>{i.texto}</span>
                  <i style={estilo} />
                </>
              )}
            </div>
            <div className="mudancas-lado sobe">
              {i.valor >= 0 && (
                <>
                  <i style={estilo} />
                  <span>{i.texto}</span>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Um todo dividido em partes, com a % dentro de cada bloco que tiver espaço. */
export function BarraDividida({ partes }: { partes: { nome: string; pct: number; dica: string }[] }) {
  return (
    <div className="dividida" role="img" aria-label={partes.map((p) => p.dica).join('; ')}>
      {partes.map((p, i) =>
        p.pct > 0 ? (
          <div
            key={p.nome}
            title={p.dica}
            style={{ flex: `${p.pct} 1 0`, background: corDaRampa(i)[0], color: corDaRampa(i)[1] }}
          >
            {p.pct >= 9 ? `${Math.round(p.pct)}%` : ''}
          </div>
        ) : null,
      )}
    </div>
  );
}

/** Ranking: uma barra por linha, com o valor escrito. A parte vermelha é o que está parado dentro do total. */
export function BarrasRanking({
  itens,
  vazio,
}: {
  itens: { id: string; nome: ReactNode; nota?: string; valor: number; texto: string; ruim?: number }[];
  vazio: string;
}) {
  if (!itens.length) return <p className="suave">{vazio}</p>;
  const maior = Math.max(1, ...itens.map((i) => i.valor));
  return (
    <ul className="ranking">
      {itens.map((i) => (
        <li key={i.id}>
          <span className="ranking-nome">
            <span>{i.nome}</span>
            <strong>{i.texto}</strong>
          </span>
          <span className="ranking-trilho" aria-hidden="true">
            {i.valor > (i.ruim ?? 0) && (
              <i style={{ width: `${((i.valor - (i.ruim ?? 0)) / maior) * 100}%`, background: COR.dado }} />
            )}
            {!!i.ruim && <i style={{ width: `${(i.ruim / maior) * 100}%`, background: COR.ruim }} />}
          </span>
          {i.nota && <small>{i.nota}</small>}
        </li>
      ))}
    </ul>
  );
}
