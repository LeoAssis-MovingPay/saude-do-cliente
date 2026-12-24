import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCarteiraRegistradora } from '../api/consultas';
import type { CarteiraRegistradora, SituacaoRegistradora } from '../api/tipos';
import { Carregando, Falha } from '../componentes/Estado';
import { SeloRegistradora, diasDoGrafico, n0, p1 } from '../componentes/SecaoRegistradora';
import { GraficoEmpilhado } from '../componentes/graficos';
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

function Conteudo({ d }: { d: CarteiraRegistradora }) {
  const [filtro, setFiltro] = useState<SituacaoRegistradora | ''>('');
  const conta = (s: SituacaoRegistradora | '') => d.empresas.filter((e) => !s || e.situacao === s).length;
  const soma = (f: (e: CarteiraRegistradora['empresas'][number]) => number) =>
    d.empresas.reduce((a, e) => a + f(e), 0);
  const urs = soma((e) => e.urs);
  const paradas = soma((e) => e.paradas);
  const comParcelas = d.empresas.some((e) => e.parcelas != null);
  const semUr = soma((e) => (e.parcelas ?? 0) - (e.parcelasComUr ?? 0));
  const velha = d.lido_em && Date.now() - Date.parse(d.lido_em) > 4 * 86_400_000;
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
            de {d.empresas.length} que usam registradora
          </span>
        </div>
        <dl>
          <Fato
            rotulo="Parcelas sem UR"
            valor={comParcelas ? n0(semUr) : '—'}
            nota={
              comParcelas ? `há mais de ${d.carencia_dias_uteis} dias úteis` : 'banco de transações não lido'
            }
          />
          <Fato
            rotulo="URs paradas"
            valor={n0(paradas)}
            nota={urs ? `${p1((paradas / urs) * 100)} das enviadas` : '—'}
          />
          <Fato rotulo="URs enviadas" valor={n0(urs)} nota="em 21 dias" />
        </dl>
      </section>

      <section className="cartao" style={{ padding: 0 }}>
        <div className="abas" role="group" aria-label="Filtrar por situação" style={{ padding: '0 16px' }}>
          {FILTROS.filter(([s]) => !s || s === filtro || conta(s) > 0).map(([s, nome]) => (
            <button key={nome} type="button" aria-pressed={filtro === s} onClick={() => setFiltro(s)}>
              {nome} ({conta(s)})
            </button>
          ))}
        </div>
        <div className="rolagem">
          <table className="tabela" style={{ minWidth: 880 }}>
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Situação</th>
                <th className="dir">Nota</th>
                <th className="dir">Parcelas com UR</th>
                <th className="dir">URs paradas</th>
                <th>Última UR</th>
                <th>O que olhar</th>
              </tr>
            </thead>
            <tbody>
              {d.empresas
                .filter((e) => !filtro || e.situacao === filtro)
                .map((e) => (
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
                    <td className="dir">{p1(e.coberturaPct)}</td>
                    <td className="dir">
                      {n0(e.paradas)}
                      <div className="suave" style={{ fontSize: 12 }}>
                        {p1(e.paradasPct)}
                      </div>
                    </td>
                    <td>{e.ultima_ur ? new Date(e.ultima_ur).toLocaleDateString('pt-BR') : '—'}</td>
                    <td>{e.motivo ?? ''}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="cartao">
        <h2 style={{ marginBottom: 12 }}>URs por dia</h2>
        <GraficoEmpilhado dias={diasDoGrafico(d.dias)} bom="Aceitas" ruim="Paradas" />
        <p className="suave" style={{ margin: '12px 0 0', fontSize: 13 }}>
          {d.sem_registradora} clientes do cadastro não usam registradora.
          {d.lido_em &&
            ` Última leitura: ${new Date(d.lido_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.`}
        </p>
      </section>
    </>
  );
}
