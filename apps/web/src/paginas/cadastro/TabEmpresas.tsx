import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useEmpresasCadastro } from '../../api/consultas';
import { useAdmin } from '../../api/conta';
import type { EmpresaCadastro } from '../../api/tipos';
import { Carregando, Falha } from '../../componentes/Estado';
import { FormEmpresa } from '../../componentes/cadastro/FormEmpresa';

export function TabEmpresas() {
  const [busca, setBusca] = useState('');
  const [inativas, setInativas] = useState(false);
  const [aberta, setAberta] = useState<EmpresaCadastro | 'nova' | null>(null);
  const { data, isLoading, error } = useEmpresasCadastro(busca, inativas);
  const admin = useAdmin();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 20 }}>
      <div className="linha entre">
        <div className="linha">
          <input
            className="campo"
            type="search"
            aria-label="Pesquisar empresa"
            placeholder="Nome, customers_id ou CNPJ"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <label className="linha suave" style={{ gap: 6 }}>
            <input type="checkbox" checked={inativas} onChange={(e) => setInativas(e.target.checked)} />{' '}
            Mostrar inativas
          </label>
        </div>
        {admin && (
          <button type="button" className="botao primario" onClick={() => setAberta('nova')}>
            Nova empresa
          </button>
        )}
      </div>

      {aberta && (
        <FormEmpresa empresa={aberta === 'nova' ? undefined : aberta} aoFechar={() => setAberta(null)} />
      )}

      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}
      <div className="rolagem">
        <table className="tabela">
          <thead>
            <tr>
              <th>customers_id</th>
              <th>Empresa</th>
              <th>Usuários</th>
              <th>Grupos</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data?.map((e) => (
              <tr key={e.id}>
                <td>{e.customer_id ?? '—'}</td>
                <td>
                  <Link to={`/empresas/${e.id}`} style={{ fontWeight: 600, color: 'inherit' }}>
                    {e.nome}
                  </Link>
                  {e.cnpj && (
                    <div className="suave" style={{ fontSize: 12 }}>
                      {e.cnpj}
                    </div>
                  )}
                </td>
                <td>{e.usuarios}</td>
                <td>{e.grupos}</td>
                <td>
                  {e.ativo ? (
                    <span className="badge saudavel">Ativa</span>
                  ) : (
                    <span className="badge neutro">Inativa</span>
                  )}
                </td>
                <td>
                  {admin && (
                    <button type="button" className="botao" onClick={() => setAberta(e)}>
                      Editar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <span className="suave">{data?.length ?? 0} empresas</span>
    </div>
  );
}
