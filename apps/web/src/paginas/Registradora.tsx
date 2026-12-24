import { type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCarteiraRegistradora } from '../api/consultas';
import type { CarteiraRegistradora, SituacaoRegistradora } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { SeloRegistradora, diaCurto, diasDoGrafico, n0, p1 } from '../componentes/SecaoRegistradora';
import { BarrasRanking, GraficoEmpilhado, GraficoLinha } from '../componentes/graficos';
import { nomeMesLongo, pct } from '../componentes/tpv';
import { Fato } from './Tpv';

/** Quem vende precisa ter UR, e a UR precisa chegar à registradora. */
export function Registradora() {
  const { data, isLoading, error } = useCarteiraRegistradora();
  return (
    <>
      <header>
        <h1>Registradora</h1>
        <p className="suave" style={{ margin: '4px 0 0' }}>
          Quem vende precisa ter UR, e a UR precisa chegar à registradora. Últimos 21 dias.
        </p>
      </header>
      {isLoading ? (
        <Carregando />
      ) : error || !data ? (
        <Falha erro={error} />
      ) : data.empresas.length === 0 ? (
        <section className="cartao suave">
          Nenhuma leitura da registradora ainda. Os clientes aparecem aqui depois da primeira rodada da rotina
          de uso no servidor.
        </section>
      ) : (
        <Conteudo d={data} />
      )}
    </>
  );
}

const FILTROS: [SituacaoRegistradora | '', string][] = [
  ['', 'Todos'],
  ['critico', 'Críticos'],
  ['atencao', 'Atenção'],
  ['em_dia', 'Em dia'],
  ['sem_dados', 'Sem dados'],
];

const ORDENS = {
  situacao: 'Situação (pior primeiro)',
  paradas: 'Mais URs paradas',
  cobertura: 'Menor cobertura',
  nota: 'Menor nota',
  urs: 'Mais URs',
  nome: 'Nome (A–Z)',
} as const;
type Ordem = keyof typeof ORDENS;
type Empresa = CarteiraRegistradora['empresas'][number];
const COMPARAR: Record<Exclude<Ordem, 'situacao'>, (a: Empresa, b: Empresa) => number> = {
  paradas: (a, b) => b.paradas - a.paradas,
  cobertura: (a, b) => (a.coberturaPct ?? 101) - (b.coberturaPct ?? 101),
  nota: (a, b) => (a.nota ?? 101) - (b.nota ?? 101),
  urs: (a, b) => b.urs - a.urs,
  nome: (a, b) => a.nome.localeCompare(b.nome, 'pt-BR'),
};

function Conteudo({ d }: { d: CarteiraRegistradora }) {
  const [filtro, setFiltro] = useState<SituacaoRegistradora | ''>('');
  const [busca, setBusca] = useState('');
  const [registradora, setRegistradora] = useState('');
  const [ordem, setOrdem] = useState<Ordem>('situacao');
  const conta = (s: SituacaoRegistradora | '') => d.empresas.filter((e) => !s || e.situacao === s).length;
  const soma = (f: (e: Empresa) => number) => d.empresas.reduce((a, e) => a + f(e), 0);
  const urs = soma((e) => e.urs);
  const paradas = soma((e) => e.paradas);
  const parcelas = soma((e) => e.parcelas ?? 0);
  const comUr = soma((e) => e.parcelasComUr ?? 0);
  const semCredencial = d.empresas.filter((e) => e.credencial !== 'ok').length;
  const velha = d.lido_em && Date.now() - Date.parse(d.lido_em) > 4 * 86_400_000;
  const nomes = [...new Set(d.empresas.flatMap((e) => e.registradoras))].sort();
  const linhas = d.empresas.filter(
    (e) =>
      (!filtro || e.situacao === filtro) &&
      (!registradora || e.registradoras.includes(registradora)) &&
      e.nome.toLowerCase().includes(busca.trim().toLowerCase()),
  );
  if (ordem !== 'situacao') linhas.sort(COMPARAR[ordem]);
  // fim de semana quase não tem venda com UR: a porcentagem pularia por causa de meia dúzia de parcelas
  const cobertura = d.dias
    .filter((x) => x.parcelas && ![0, 6].includes(new Date(`${x.dia}T12:00:00`).getDay()))
    .slice(-14);
  const pctDe = (parte: number, todo: number) => (todo ? (parte / todo) * 100 : null);
  const motivosTotal = d.motivos.reduce((a, m) => a + m.urs, 0);
  return (
    <>
      {velha && (
        <p className="aviso-leitura" role="alert">
          A última leitura foi em {new Date(d.lido_em as string).toLocaleDateString('pt-BR')}. A rotina do
          servidor parece parada; enquanto isso, a registradora não pesa na saúde.
        </p>
      )}
      <section className="cartao numeros-topo">
        <div>
          <div className="suave" style={{ fontSize: 13 }}>
            Clientes que precisam de ação
          </div>
          <span className="numero-grande">{conta('critico')}</span>{' '}
          <span className="suave" style={{ fontSize: 13 }}>
            de {d.empresas.length} que usam registradora, e {conta('atencao')} em atenção
          </span>
        </div>
        <dl>
          <Fato rotulo="URs enviadas" valor={n0(urs)} nota="em 21 dias" />
          <Fato rotulo="URs paradas" valor={n0(paradas)} nota={`${p1(pctDe(paradas, urs))} das enviadas`} />
          <Fato
            rotulo="Parcelas com UR"
            valor={p1(pctDe(comUr, parcelas))}
            nota={parcelas ? `${n0(parcelas - comUr)} ainda sem UR` : 'parcelas não lidas'}
          />
          <Fato rotulo="Sem credencial válida" valor={n0(semCredencial)} nota="recusada ou sem token" />
        </dl>
      </section>

      <section className="grade" style={{ ['--min' as string]: '420px' }}>
        <Grafico titulo="URs por dia" nota="O que a registradora aceitou e o que parou">
          <GraficoEmpilhado dias={diasDoGrafico(d.dias)} bom="Aceitas" ruim="Paradas" />
        </Grafico>
        <Grafico
          titulo="Parcelas com UR, por dia da venda"
          nota={`Os últimos ${d.carencia_dias_uteis} dias úteis costumam cair: a UR ainda está a caminho`}
        >
          {cobertura.length > 1 ? (
            <GraficoLinha
              rotulo="Parcelas com UR por dia"
              altura={228}
              teto={100}
              pontos={cobertura.map((x) => ({
                nome: diaCurto(x.dia),
                valor: pctDe(x.parcelasComUr ?? 0, x.parcelas ?? 0),
                nota: `${n0(x.parcelasComUr)} de ${n0(x.parcelas)}`,
              }))}
              valor={p1}
              eixo={(v) => `${v}%`}
            />
          ) : (
            <p className="suave">As parcelas aparecem quando a rotina conseguir ler o MySQL.</p>
          )}
        </Grafico>
      </section>

      <section className="grade" style={{ ['--min' as string]: '420px' }}>
        <Grafico titulo="Por que pararam" nota="URs que não chegaram, por motivo">
          <BarrasRanking
            vazio="Nenhuma UR parada."
            itens={d.motivos.map((m) => ({
              id: m.texto,
              nome: m.texto,
              valor: m.urs,
              ruim: m.urs,
              texto: n0(m.urs),
              nota: `${p1(pctDe(m.urs, motivosTotal))} · ${m.clientes} ${m.clientes === 1 ? 'cliente' : 'clientes'} · desde ${diaCurto(m.desde)}. ${m.acao}.`,
            }))}
          />
        </Grafico>
        <Grafico titulo="Onde estão paradas" nota="Os clientes com mais URs paradas">
          <BarrasRanking
            vazio="Nenhuma UR parada."
            itens={[...d.empresas]
              .filter((e) => e.paradas > 0)
              .sort((a, b) => b.paradas - a.paradas)
              .slice(0, 6)
              .map((e) => ({
                id: e.id,
                nome: <Link to={`/empresas/${e.id}?aba=registradora`}>{e.nome}</Link>,
                valor: e.paradas,
                ruim: e.paradas,
                texto: n0(e.paradas),
                nota: `${p1(e.paradasPct)} das URs do cliente`,
              }))}
          />
        </Grafico>
        <Grafico titulo="Por registradora" nota="Tamanho = URs enviadas; em vermelho, as paradas">
          <BarrasRanking
            vazio="Sem leitura."
            itens={d.por_registradora.map((r) => ({
              id: r.nome,
              nome: r.nome,
              valor: r.urs,
              ruim: r.paradas,
              texto: n0(r.urs),
              nota: `${r.clientes} ${r.clientes === 1 ? 'cliente' : 'clientes'}${r.criticos ? `, ${r.criticos} em caso crítico` : ''} · ${p1(pctDe(r.paradas, r.urs))} paradas`,
            }))}
          />
        </Grafico>
        <Grafico titulo="URs por mês" nota="Criadas nos meses fechados">
          <BarrasRanking
            vazio="Ainda sem mês fechado."
            itens={d.urs_por_mes.map((m, i) => {
              const antes = d.urs_por_mes[i - 1]?.urs;
              return {
                id: m.mes,
                nome: nomeMesLongo(m.mes),
                valor: m.urs,
                texto: n0(m.urs),
                nota: antes ? `${pct(((m.urs - antes) / antes) * 100)} no mês` : undefined,
              };
            })}
          />
        </Grafico>
      </section>

      <section className="cartao" style={{ padding: 0 }}>
        <div className="filtros-linha">
          <div>
            <h2>Clientes</h2>
            <span className="suave" style={{ fontSize: 13 }}>
              {linhas.length} de {d.empresas.length}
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
              Registradora
              <select
                className="campo"
                value={registradora}
                onChange={(e) => setRegistradora(e.target.value)}
              >
                <option value="">Todas</option>
                {nomes.map((n) => (
                  <option key={n}>{n}</option>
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
        <div className="abas" role="group" aria-label="Filtrar por situação" style={{ padding: '0 16px' }}>
          {FILTROS.filter(([s]) => !s || s === filtro || conta(s) > 0).map(([s, nome]) => (
            <button key={nome} type="button" aria-pressed={filtro === s} onClick={() => setFiltro(s)}>
              {nome} ({conta(s)})
            </button>
          ))}
        </div>
        <div className="rolagem">
          <table className="tabela" style={{ minWidth: 980 }}>
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Situação</th>
                <th className="dir">Nota</th>
                <th className="dir">URs enviadas</th>
                <th className="dir">Paradas</th>
                <th className="dir">Parcelas com UR</th>
                <th>Última UR</th>
                <th>O que olhar</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((e) => (
                <tr key={e.id}>
                  <td>
                    <Link
                      to={`/empresas/${e.id}?aba=registradora`}
                      style={{ fontWeight: 600, color: 'inherit' }}
                    >
                      {e.nome}
                    </Link>
                    <div className="suave" style={{ fontSize: 12 }}>
                      {e.registradoras.join(', ')}
                    </div>
                  </td>
                  <td>
                    <SeloRegistradora s={e.situacao} />
                  </td>
                  <td className="dir">
                    <strong>{e.nota ?? '—'}</strong>
                  </td>
                  <td className="dir">{n0(e.urs)}</td>
                  <td className="dir">
                    {n0(e.paradas)}
                    <div className="suave" style={{ fontSize: 12 }}>
                      {p1(e.paradasPct)}
                    </div>
                  </td>
                  <td className="dir">
                    {p1(e.coberturaPct)}
                    {!!e.parcelas && (
                      <div className="suave" style={{ fontSize: 12 }}>
                        faltam {n0(e.parcelas - (e.parcelasComUr ?? 0))}
                      </div>
                    )}
                  </td>
                  <td>{e.ultima_ur ? new Date(e.ultima_ur).toLocaleDateString('pt-BR') : '—'}</td>
                  <td>{e.motivo ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="suave" style={{ margin: 0, padding: '14px 24px', fontSize: 13 }}>
          {linhas.length === 0 && 'Nenhum cliente com esse filtro. '}
          {d.sem_registradora} clientes do cadastro não usam registradora.
          {d.lido_em &&
            ` Última leitura: ${new Date(d.lido_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.`}
        </p>
      </section>
    </>
  );
}

function Grafico({ titulo, nota, children }: { titulo: string; nota: string; children: ReactNode }) {
  return (
    <article
      className="cartao"
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14, alignContent: 'start' }}
    >
      <div>
        <h2>{titulo}</h2>
        <span className="suave" style={{ fontSize: 13 }}>
          {nota}
        </span>
      </div>
      {children}
    </article>
  );
}
