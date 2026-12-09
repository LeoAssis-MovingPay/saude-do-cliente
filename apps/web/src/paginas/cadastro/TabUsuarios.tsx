import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useEmpresasCadastro, useUsuariosCadastro } from '../../api/consultas';
import { useAdmin } from '../../api/conta';
import type { UsuarioCadastro } from '../../api/tipos';
import { Carregando, Falha } from '../../componentes/Estado';
import { FormUsuario } from '../../componentes/cadastro/FormUsuario';

export function TabUsuarios() {
  const [empresaId, setEmpresaId] = useState('');
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<UsuarioCadastro | 'novo' | null>(null);
  const empresas = useEmpresasCadastro('', false);
  const { data, isLoading, error } = useUsuariosCadastro(empresaId, busca);
  const admin = useAdmin();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 20 }}>
      <div className="linha entre">
        <div className="linha">
          <select
            className="campo"
            aria-label="Empresa"
            value={empresaId}
            onChange={(e) => setEmpresaId(e.target.value)}
          >
            <option value="">Todas as empresas (pesquise)</option>
            {empresas.data?.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nome}
                {e.customer_id ? ` (${e.customer_id})` : ''}
              </option>
            ))}
          </select>
          <input
            className="campo"
            type="search"
            aria-label="Pesquisar usuário"
            placeholder="Nome, telefone ou e-mail"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        {admin && (
          <button type="button" className="botao primario" onClick={() => setAberto('novo')}>
            Novo usuário
          </button>
        )}
      </div>

      {aberto && (
        <FormUsuario
          usuario={aberto === 'novo' ? undefined : aberto}
          empresaId={empresaId || undefined}
          aoFechar={() => setAberto(null)}
        />
      )}

      {!empresaId && busca.length < 3 && (
        <p className="suave">Escolha uma empresa ou pesquise com pelo menos 3 letras.</p>
      )}
      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}
      {data && (
        <div className="rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>Usuário</th>
                <th>Empresa</th>
                <th>WhatsApp</th>
                <th>E-mail</th>
                <th>Chatwoot</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.map((u) => (
                <tr key={u.id}>
                  <td>
                    <Link to={`/usuarios/${u.id}`} style={{ fontWeight: 600, color: 'inherit' }}>
                      {u.nome}
                    </Link>
                    {u.area && (
                      <div className="suave" style={{ fontSize: 12 }}>
                        {u.area}
                      </div>
                    )}
                  </td>
                  <td>{u.empresa_nome}</td>
                  <td>{u.telefone ?? '—'}</td>
                  <td>{u.email ?? '—'}</td>
                  <td>
                    {u.chatwoot_contact_id ? (
                      <span className="badge saudavel">vinculado</span>
                    ) : (
                      <span className="badge neutro">sem vínculo</span>
                    )}
                  </td>
                  <td>{u.ativo ? 'Ativo' : 'Inativo'}</td>
                  <td>
                    {admin && (
                      <button type="button" className="botao" onClick={() => setAberto(u)}>
                        Editar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && (
        <span className="suave">
          {data.length} usuários{data.length >= 2000 ? ' (mostrando os primeiros 2.000)' : ''}
        </span>
      )}
    </div>
  );
}
