import { useState } from 'react';
import { useEmpresasCadastro, useSalvarUsuario, useUsuariosCadastro } from '../../api/consultas';
import type { UsuarioCadastro } from '../../api/tipos';
import { Carregando, Falha } from '../../componentes/Estado';
import { Campo, mensagemErro } from './comum';

const VAZIO = {
  empresa_id: '',
  nome: '',
  area: '',
  telefone: '',
  email: '',
  jira_account_id: '',
  chatwoot_contact_id: '',
  ativo: true,
};

export function TabUsuarios() {
  const [empresaId, setEmpresaId] = useState('');
  const [busca, setBusca] = useState('');
  const [editando, setEditando] = useState<{ id?: string; dados: typeof VAZIO } | null>(null);
  const empresas = useEmpresasCadastro('', false);
  const { data, isLoading, error } = useUsuariosCadastro(empresaId, busca);
  const salvar = useSalvarUsuario();

  const abrir = (u?: UsuarioCadastro) =>
    setEditando(
      u
        ? {
            id: u.id,
            dados: {
              empresa_id: u.empresa_id,
              nome: u.nome,
              area: u.area ?? '',
              telefone: u.telefone ?? '',
              email: u.email ?? '',
              jira_account_id: u.jira_account_id ?? '',
              chatwoot_contact_id: u.chatwoot_contact_id ? String(u.chatwoot_contact_id) : '',
              ativo: u.ativo,
            },
          }
        : { dados: { ...VAZIO, empresa_id: empresaId } },
    );
  const mudar = (k: keyof typeof VAZIO) => (v: string | boolean) =>
    setEditando((s) => (s ? { ...s, dados: { ...s.dados, [k]: v } } : s));
  const enviar = () => {
    if (!editando) return;
    const d = editando.dados;
    salvar.mutate(
      {
        id: editando.id,
        dados: { ...d, chatwoot_contact_id: d.chatwoot_contact_id ? Number(d.chatwoot_contact_id) : null },
      },
      { onSuccess: () => setEditando(null) },
    );
  };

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
        <button type="button" className="botao primario" onClick={() => abrir()}>
          Novo usuário
        </button>
      </div>

      {editando && (
        <form
          className="cartao"
          style={{ display: 'flex', flexDirection: 'column', gap: 14, background: '#f9fafb' }}
          onSubmit={(ev) => {
            ev.preventDefault();
            enviar();
          }}
        >
          <h2>{editando.id ? 'Editar usuário' : 'Novo usuário'}</h2>
          <div className="linha" style={{ alignItems: 'flex-end' }}>
            <label
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                fontSize: 13,
                fontWeight: 500,
                flex: '1 1 220px',
              }}
            >
              Empresa *
              <select
                className="campo"
                required
                value={editando.dados.empresa_id}
                onChange={(e) => mudar('empresa_id')(e.target.value)}
              >
                <option value="">Selecione</option>
                {empresas.data?.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nome}
                  </option>
                ))}
              </select>
            </label>
            <Campo rotulo="Nome" valor={editando.dados.nome} aoMudar={mudar('nome')} obrigatorio />
            <Campo rotulo="Área" valor={editando.dados.area} aoMudar={mudar('area')} />
            <Campo
              rotulo="WhatsApp"
              valor={editando.dados.telefone}
              aoMudar={mudar('telefone')}
              dica="(11) 99999-0001"
            />
            <Campo rotulo="E-mail" valor={editando.dados.email} aoMudar={mudar('email')} tipo="email" />
            <Campo
              rotulo="Conta Jira"
              valor={editando.dados.jira_account_id}
              aoMudar={mudar('jira_account_id')}
            />
            <Campo
              rotulo="Contato Chatwoot (id)"
              valor={editando.dados.chatwoot_contact_id}
              aoMudar={mudar('chatwoot_contact_id')}
            />
          </div>
          <label className="linha" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={editando.dados.ativo}
              onChange={(e) => mudar('ativo')(e.target.checked)}
            />{' '}
            Ativo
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
                    <strong>{u.nome}</strong>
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
                    <button type="button" className="botao" onClick={() => abrir(u)}>
                      Editar
                    </button>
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
