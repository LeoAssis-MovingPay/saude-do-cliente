import { useState } from 'react';
import { useEmpresasCadastro, useSalvarEmpresa } from '../../api/consultas';
import type { EmpresaCadastro } from '../../api/tipos';
import { Carregando, Falha } from '../../componentes/Estado';
import { Campo, mensagemErro } from './comum';

const VAZIA = { customer_id: '', nome: '', cnpj: '', responsavel: '', jira_organizacao: '', ativo: true };

export function TabEmpresas() {
  const [busca, setBusca] = useState('');
  const [inativas, setInativas] = useState(false);
  const [editando, setEditando] = useState<{ id?: string; dados: typeof VAZIA } | null>(null);
  const { data, isLoading, error } = useEmpresasCadastro(busca, inativas);
  const salvar = useSalvarEmpresa();

  const abrir = (e?: EmpresaCadastro) =>
    setEditando(
      e
        ? {
            id: e.id,
            dados: {
              customer_id: e.customer_id ?? '',
              nome: e.nome,
              cnpj: e.cnpj ?? '',
              responsavel: e.responsavel ?? '',
              jira_organizacao: e.jira_organizacao ?? '',
              ativo: e.ativo,
            },
          }
        : { dados: { ...VAZIA } },
    );
  const mudar = (k: keyof typeof VAZIA) => (v: string | boolean) =>
    setEditando((s) => (s ? { ...s, dados: { ...s.dados, [k]: v } } : s));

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
        <button type="button" className="botao primario" onClick={() => abrir()}>
          Nova empresa
        </button>
      </div>

      {editando && (
        <form
          className="cartao"
          style={{ display: 'flex', flexDirection: 'column', gap: 14, background: '#f9fafb' }}
          onSubmit={(ev) => {
            ev.preventDefault();
            salvar.mutate({ id: editando.id, dados: editando.dados }, { onSuccess: () => setEditando(null) });
          }}
        >
          <h2>{editando.id ? 'Editar empresa' : 'Nova empresa'}</h2>
          <div className="linha" style={{ alignItems: 'flex-end' }}>
            <Campo rotulo="Nome" valor={editando.dados.nome} aoMudar={mudar('nome')} obrigatorio />
            <Campo
              rotulo="customers_id"
              valor={editando.dados.customer_id}
              aoMudar={mudar('customer_id')}
              dica="id no sistema MovingPay"
            />
            <Campo rotulo="CNPJ" valor={editando.dados.cnpj} aoMudar={mudar('cnpj')} />
            <Campo rotulo="Responsável" valor={editando.dados.responsavel} aoMudar={mudar('responsavel')} />
            <Campo
              rotulo="Organização no Jira"
              valor={editando.dados.jira_organizacao}
              aoMudar={mudar('jira_organizacao')}
            />
          </div>
          <label className="linha" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={editando.dados.ativo}
              onChange={(e) => mudar('ativo')(e.target.checked)}
            />{' '}
            Ativa
          </label>
          {salvar.error && <p className="erro">{mensagemErro(salvar.error)}</p>}
          <div className="linha">
            <button type="submit" className="botao primario" disabled={salvar.isPending}>
              Salvar
            </button>
            <button type="button" className="botao" onClick={() => setEditando(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}
      <div className="rolagem">
        <table className="tabela">
          <thead>
            <tr>
              <th>customers_id</th>
              <th>Empresa</th>
              <th>Responsável</th>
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
                  <strong>{e.nome}</strong>
                  {e.cnpj && (
                    <div className="suave" style={{ fontSize: 12 }}>
                      {e.cnpj}
                    </div>
                  )}
                </td>
                <td>{e.responsavel ?? '—'}</td>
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
                  <button type="button" className="botao" onClick={() => abrir(e)}>
                    Editar
                  </button>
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
