import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCarteiraTpv } from '../api/consultas';
import { useAdmin } from '../api/conta';
import type { CarteiraTpv } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { BarraDividida, BarrasDeMudanca, GraficoLinha, corDaRampa } from '../componentes/graficos';
import { eixoReais, nomeMes, nomeMesLongo, pct, reais } from '../componentes/tpv';

/** Quanto cada cliente movimenta: do total da carteira até o histórico de cada um. Só consulta. */
export function Tpv() {
  const { data, isLoading, error } = useCarteiraTpv();
  const admin = useAdmin();
  return (
    <>
      <header className="linha entre">
        <div>
          <h1>TPV</h1>
          <p className="suave" style={{ margin: '4px 0 0' }}>
            Quanto cada cliente movimenta no console. Não muda a saúde.
          </p>
        </div>
        {admin && (
          <Link className="botao" to="/regras?topico=tpv">
            Editar níveis
          </Link>
        )}
      </header>
      {isLoading ? (
        <Carregando />
      ) : error || !data ? (
        <Falha erro={error} />
      ) : data.empresas.length === 0 ? (
        <section className="cartao suave">
          Nenhum TPV recebido ainda. Ele aparece aqui quando a rotina do servidor mandar o primeiro mês.
        </section>
      ) : (
        <Conteudo d={data} />
      )}
    </>
  );
}

const inteiro = (v: number) => v.toLocaleString('pt-BR');
const variacao = (a: number | null, b: number | null) => (a == null || !b ? null : ((a - b) / b) * 100);
const ticket = (centavos: number | null, tx: number | null) =>
  centavos != null && tx
    ? (centavos / 100 / tx).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
        maximumFractionDigits: 2,
      })
    : '—';

const ORDENS = {
  tpv: 'Maior TPV',
  queda: 'Maior queda',
  alta: 'Maior alta',
  ticket: 'Maior ticket médio',
  transacoes: 'Mais transações',
  nome: 'Nome (A–Z)',
} as const;
type Ordem = keyof typeof ORDENS;

function Conteudo({ d }: { d: CarteiraTpv }) {
  const [alvo, setAlvo] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [nivel, setNivel] = useState('');
  const [ordem, setOrdem] = useState<Ordem>('tpv');
  const fim = d.meses.length - 1;
  const mesAnterior = nomeMesLongo(d.meses[fim - 1] ?? d.mes).split(' ')[0];

  const xs = d.empresas.map((e) => {
    const atual = e.serie[fim] ?? null;
    const anterior = e.serie[fim - 1] ?? null;
    return { ...e, atual, anterior, medio: atual != null && e.transacoes ? atual / e.transacoes : null };
  });
  const somaMes = (i: number) => {
    const v = xs.flatMap((e) => (e.serie[i] == null ? [] : [e.serie[i] as number]));
    return v.length ? v.reduce((a, b) => a + b, 0) : null;
  };
  const total = somaMes(fim) ?? 0;
  const um = xs.find((e) => e.id === alvo);
  const serie = um ? um.serie : d.meses.map((_, i) => somaMes(i));
  const atual = serie[fim] ?? null;
  const contra = variacao(atual, serie[fim - 1] ?? null);
  const comTx = xs.filter((e) => e.transacoes != null && e.atual != null);
  const tx = um ? um.transacoes : comTx.length ? comTx.reduce((a, e) => a + (e.transacoes ?? 0), 0) : null;
  // ticket médio só com quem tem os dois números
  const baseTicket = um ? um.atual : comTx.reduce((a, e) => a + (e.atual ?? 0), 0);
  const maiores = [...xs].sort((a, b) => (b.atual ?? 0) - (a.atual ?? 0));
  const top3 = total ? (maiores.slice(0, 3).reduce((a, e) => a + (e.atual ?? 0), 0) / total) * 100 : 0;
  const emQueda = xs.filter((e) => e.alerta_queda).length;

  const mudancas = xs
    .filter((e) => e.atual != null && e.anterior != null && e.atual !== e.anterior)
    .map((e) => ({ ...e, dif: (e.atual as number) - (e.anterior as number) }))
    .sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif))
    .slice(0, 6)
    .sort((a, b) => b.dif - a.dif);
  const niveis = d.niveis.map((n, i) => {
    const dele = xs.filter((e) => e.nivel === n.letra);
    const v = dele.reduce((a, e) => a + (e.atual ?? 0), 0);
    return { ...n, i, clientes: dele.length, v, pct: total ? (v / total) * 100 : 0 };
  });

  const menosInfinito = (v: number | null) => v ?? Number.NEGATIVE_INFINITY;
  const comparar: Record<Ordem, (a: (typeof xs)[number], b: (typeof xs)[number]) => number> = {
    tpv: (a, b) => (b.atual ?? -1) - (a.atual ?? -1),
    queda: (a, b) => (a.vs_media_pct ?? 1e9) - (b.vs_media_pct ?? 1e9),
    alta: (a, b) => (b.vs_media_pct ?? -1e9) - (a.vs_media_pct ?? -1e9),
    ticket: (a, b) => (b.medio ?? -1) - (a.medio ?? -1),
    transacoes: (a, b) => (menosInfinito(b.transacoes) > menosInfinito(a.transacoes) ? 1 : -1),
    nome: (a, b) => a.nome.localeCompare(b.nome, 'pt-BR'),
  };
  const linhas = xs
    .filter((e) => (!nivel || e.nivel === nivel) && e.nome.toLowerCase().includes(busca.trim().toLowerCase()))
    .sort(comparar[ordem]);
  const abrir = (id: string) => {
    setAlvo(id === alvo ? null : id);
    document.getElementById('tpv-grafico')?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <>
      <section className="cartao" id="tpv-grafico" style={{ display: 'grid', gap: 20 }}>
        <div className="numeros-topo">
          <div>
            <div className="linha" style={{ minHeight: 40 }}>
              <h2>{um ? um.nome : 'Carteira toda'}</h2>
              {um && (
                <>
                  <button type="button" className="botao botao-pequeno" onClick={() => setAlvo(null)}>
                    Ver carteira toda
                  </button>
                  <Link to={`/empresas/${um.id}`} style={{ fontSize: 13 }}>
                    Abrir empresa
                  </Link>
                </>
              )}
            </div>
            <div className="numero-grande">{reais(atual)}</div>
            <div className="suave" style={{ fontSize: 13 }}>
              em {nomeMesLongo(d.mes)} · <strong>{pct(contra)}</strong> contra {mesAnterior}
            </div>
          </div>
          <dl>
            {um ? (
              <Fato
                rotulo="Nível"
                valor={um.nivel ?? '—'}
                nota={um.fixo ? 'fixado em Regras' : 'pelo TPV do mês'}
              />
            ) : (
              <Fato
                rotulo="Clientes em queda"
                valor={String(emQueda)}
                nota={`${d.alerta_queda_pct}% ou mais abaixo da média`}
              />
            )}
            {um ? (
              <Fato
                rotulo="Parte da carteira"
                valor={
                  total && um.atual != null
                    ? `${((um.atual / total) * 100).toFixed(1).replace('.', ',')}%`
                    : '—'
                }
                nota="do TPV total"
              />
            ) : (
              <Fato rotulo="3 maiores clientes" valor={`${Math.round(top3)}%`} nota="do TPV total" />
            )}
            <Fato
              rotulo="Transações"
              valor={tx == null ? '—' : inteiro(tx)}
              nota={tx == null ? 'ainda não recebidas' : 'no mês'}
            />
            <Fato rotulo="Ticket médio" valor={ticket(baseTicket, tx)} nota="por transação" />
          </dl>
        </div>
        <GraficoLinha
          rotulo={`TPV por mês, ${um ? um.nome : 'carteira toda'}`}
          pontos={d.meses.map((m, i) => ({
            nome: nomeMes(m),
            valor: serie[i] ?? null,
            nota:
              i > 0 && variacao(serie[i] ?? null, serie[i - 1] ?? null) != null
                ? `${pct(variacao(serie[i] ?? null, serie[i - 1] ?? null))} no mês`
                : undefined,
          }))}
          valor={(v) => reais(v)}
          eixo={eixoReais}
        />
      </section>

      <section className="grade" style={{ ['--min' as string]: '360px' }}>
        <article className="cartao" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <div>
            <h2>Quem mais mudou contra {mesAnterior}</h2>
            <span className="suave" style={{ fontSize: 13 }}>
              Em R$, para mostrar o que pesa no total
            </span>
          </div>
          {mudancas.length ? (
            <BarrasDeMudanca
              itens={mudancas.map((e) => ({
                id: e.id,
                nome: e.nome,
                valor: e.dif,
                texto: `${e.dif > 0 ? '+' : '−'}${reais(Math.abs(e.dif)).replace('R$ ', '')}`,
                dica: `${e.nome}: ${pct(variacao(e.atual, e.anterior))} contra ${mesAnterior}`,
              }))}
            />
          ) : (
            <p className="suave" style={{ margin: 0 }}>
              Precisa de dois meses seguidos para comparar.
            </p>
          )}
        </article>
        <article className="cartao" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <div>
            <h2>De onde vem o TPV</h2>
            <span className="suave" style={{ fontSize: 13 }}>
              Parte de cada nível no total do mês
            </span>
          </div>
          <BarraDividida
            partes={niveis.map((n) => ({
              nome: n.letra,
              pct: n.pct,
              dica: `Nível ${n.letra} (${n.nome}): ${reais(n.v)}, ${n.pct.toFixed(1).replace('.', ',')}%`,
            }))}
          />
          <table className="tabela">
            <thead>
              <tr>
                <th>Nível</th>
                <th className="dir">Clientes</th>
                <th className="dir">TPV</th>
              </tr>
            </thead>
            <tbody>
              {niveis.map((n) => (
                <tr key={n.letra}>
                  <td>
                    <span className="linha" style={{ gap: 9, flexWrap: 'nowrap' }}>
                      <i style={{ width: 10, height: 10, borderRadius: 3, background: corDaRampa(n.i)[0] }} />
                      {n.letra} · {n.nome}
                    </span>
                  </td>
                  <td className="dir">{n.clientes}</td>
                  <td className="dir">{reais(n.v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
      </section>

      <section className="cartao" style={{ padding: 0 }}>
        <div className="filtros-linha">
          <div>
            <h2>Clientes</h2>
            <span className="suave" style={{ fontSize: 13 }}>
              Clique no nome para ver o histórico no gráfico
            </span>
          </div>
          <div className="linha" style={{ alignItems: 'flex-end' }}>
            <label className="rotulo-campo">
              Buscar
              <input
                className="campo"
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </label>
            <label className="rotulo-campo">
              Nível
              <select className="campo" value={nivel} onChange={(e) => setNivel(e.target.value)}>
                <option value="">Todos</option>
                {d.niveis.map((n) => (
                  <option key={n.letra} value={n.letra}>
                    {n.letra} · {n.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className="rotulo-campo">
              Ordem
              <select className="campo" value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)}>
                {Object.entries(ORDENS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className="rolagem">
          <table className="tabela" style={{ minWidth: 860 }}>
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Nível</th>
                <th className="dir">TPV</th>
                <th className="dir">Contra a média de 3 meses</th>
                <th className="dir">Parte do total</th>
                <th className="dir">Transações</th>
                <th className="dir">Ticket médio</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((e) => (
                <tr key={e.id}>
                  <td>
                    <button
                      type="button"
                      className="botao-link"
                      aria-pressed={e.id === alvo}
                      style={{
                        color: 'var(--primaria)',
                        fontWeight: e.id === alvo ? 700 : 500,
                        textAlign: 'left',
                      }}
                      onClick={() => abrir(e.id)}
                    >
                      {e.nome}
                    </button>
                  </td>
                  <td>
                    {e.nivel ?? '—'}
                    {e.fixo ? ' (fixo)' : ''}
                  </td>
                  <td className="dir">
                    <strong>{reais(e.atual)}</strong>
                  </td>
                  <td className="dir">
                    {e.alerta_queda ? (
                      <span className="badge risco">{pct(e.vs_media_pct)}</span>
                    ) : (
                      pct(e.vs_media_pct)
                    )}
                  </td>
                  <td className="dir">
                    {total && e.atual != null
                      ? `${((e.atual / total) * 100).toFixed(1).replace('.', ',')}%`
                      : '—'}
                  </td>
                  <td className="dir">{e.transacoes == null ? '—' : inteiro(e.transacoes)}</td>
                  <td className="dir">{ticket(e.atual, e.transacoes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="suave" style={{ margin: 0, padding: '14px 24px', fontSize: 13 }}>
          {linhas.length === 0 && 'Nenhum cliente com esse filtro. '}
          {d.sem_tpv > 0 && `${d.sem_tpv} clientes do cadastro sem TPV nos últimos 12 meses. `}
          {d.ultimo_envio.em &&
            `Último envio: ${new Date(d.ultimo_envio.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.`}
        </p>
      </section>
    </>
  );
}

export function Fato({ rotulo, valor, nota }: { rotulo: string; valor: string; nota: string }) {
  return (
    <div>
      <dt>{rotulo}</dt>
      <dd>
        <strong>{valor}</strong>
      </dd>
      <dd>{nota}</dd>
    </div>
  );
}
