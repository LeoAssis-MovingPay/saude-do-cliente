import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useEmpresas, useOcultarEmpresas } from '../api/consultas';
import { useAdmin } from '../api/conta';
import { Carregando, Falha } from '../componentes/Estado';
import { BadgeFaixa } from '../componentes/Faixa';
import { SeloPrioridade } from '../componentes/tpv';
import { mensagemErro } from './cadastro/comum';

/** Empresas tiradas da lista e da visão geral. Continuam calculadas; o admin pode mostrar de novo. */
export function EmpresasOcultas() {
  const { data, isLoading, error } = useEmpresas('', '', true);
  const admin = useAdmin();
  const mostrar = useOcultarEmpresas();
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const alternar = (id: string) =>
    setMarcadas((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <>
      <nav className="suave">
        <Link to="/empresas">Empresas</Link> / Ocultas
      </nav>
      <header className="linha entre" style={{ alignItems: 'flex-end' }}>
        <div>
          <h1>Empresas ocultas</h1>
          <p className="suave" style={{ margin: '4px 0 0', maxWidth: 720 }}>
            Não aparecem na lista de empresas nem na visão geral, mas continuam com saúde, TPV e tickets
            calculados.
          </p>
        </div>
        {admin && marcadas.size > 0 && (
          <button
            type="button"
            className="botao primario"
            disabled={mostrar.isPending}
            onClick={() =>
              mostrar.mutate(
                { ids: [...marcadas], oculta: false },
                { onSuccess: () => setMarcadas(new Set()) },
              )
            }
          >
            Mostrar de novo ({marcadas.size})
          </button>
        )}
      </header>
      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}
      {mostrar.error && <p className="erro">{mensagemErro(mostrar.error)}</p>}
      {data && data.length === 0 && <p className="cartao suave">Nenhuma empresa oculta.</p>}
      {data && data.length > 0 && (
        <section className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="tabela" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                {admin && <th style={{ width: 40 }} />}
                <th>Empresa</th>
                <th>Saúde</th>
                <th>Prioridade</th>
                <th>Ocultada</th>
                {admin && <th />}
              </tr>
            </thead>
            <tbody>
              {data.map((e) => (
                <tr key={e.id}>
                  {admin && (
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Selecionar ${e.nome}`}
                        checked={marcadas.has(e.id)}
                        onChange={() => alternar(e.id)}
                      />
                    </td>
                  )}
                  <td>
                    <Link to={`/empresas/${e.id}`} style={{ fontWeight: 600, color: 'inherit' }}>
                      {e.nome}
                    </Link>
                    <div className="suave" style={{ fontSize: 12 }}>
                      {e.usuarios} {e.usuarios === 1 ? 'usuário' : 'usuários'}
                    </div>
                  </td>
                  <td>
                    <span className="linha" style={{ gap: 8, flexWrap: 'nowrap' }}>
                      <strong>{e.score ?? '—'}</strong>
                      <BadgeFaixa faixa={e.faixa} />
                    </span>
                  </td>
                  <td>
                    <SeloPrioridade tpv={e.tpv} />
                  </td>
                  <td style={{ fontSize: 13 }}>
                    {e.oculta_em ? new Date(e.oculta_em).toLocaleDateString('pt-BR') : '—'}
                    {e.oculta_por && <div className="suave">por {e.oculta_por}</div>}
                  </td>
                  {admin && (
                    <td>
                      <button
                        type="button"
                        className="botao"
                        disabled={mostrar.isPending}
                        onClick={() => mostrar.mutate({ ids: [e.id], oculta: false })}
                      >
                        Mostrar de novo
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
