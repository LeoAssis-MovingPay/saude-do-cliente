import { useEffect, useState } from 'react';
import { useUsuariosCadastro, useVincularUsuarios } from '../../api/consultas';
import type { UsuarioCadastro } from '../../api/tipos';
import { mensagemErro } from '../../paginas/cadastro/comum';
import { Modal } from './Modal';

/** Trazer para a empresa quem já está cadastrado em outra. Dá para marcar vários, de pesquisas diferentes. */
export function VincularUsuario({
  empresa,
  aoFechar,
}: { empresa: { id: string; nome: string }; aoFechar: () => void }) {
  const [texto, setTexto] = useState('');
  const [busca, setBusca] = useState('');
  const [marcados, setMarcados] = useState<UsuarioCadastro[]>([]);
  useEffect(() => {
    const t = setTimeout(() => setBusca(texto.trim()), 300);
    return () => clearTimeout(t);
  }, [texto]);
  const q = useUsuariosCadastro('', busca);
  const vincular = useVincularUsuarios();
  const pesquisou = busca.length >= 3;
  const achados = pesquisou ? (q.data ?? []) : [];
  const ids = new Set(marcados.map((u) => u.id));
  const alternar = (u: UsuarioCadastro) =>
    setMarcados((m) => (ids.has(u.id) ? m.filter((x) => x.id !== u.id) : [...m, u]));
  // o marcado que saiu da pesquisa continua à vista
  const linhas = [...marcados, ...achados.filter((u) => !ids.has(u.id))].slice(0, 50);

  return (
    <Modal titulo={`Vincular usuário a ${empresa.nome}`} aoFechar={aoFechar} largura={620}>
      <form
        style={{ display: 'grid', gap: 14 }}
        onSubmit={(e) => {
          e.preventDefault();
          vincular.mutate({ empresa: empresa.id, usuario_ids: [...ids] }, { onSuccess: aoFechar });
        }}
      >
        <label className="rotulo-campo">
          Quem já está cadastrado
          <input
            className="campo"
            type="search"
            placeholder="Nome, telefone ou e-mail"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          />
        </label>
        {linhas.length > 0 && (
          <ul className="lista-vincular">
            {linhas.map((u) => {
              const jaEsta = u.empresa_id === empresa.id;
              return (
                <li key={u.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={jaEsta || ids.has(u.id)}
                      disabled={jaEsta}
                      onChange={() => alternar(u)}
                    />
                    <span>
                      <strong>{u.nome}</strong>
                      <span className="suave">
                        {[u.telefone, u.email].filter(Boolean).join(' · ') || 'sem contato cadastrado'}
                      </span>
                    </span>
                    <span className="suave">{jaEsta ? 'já está aqui' : u.empresa_nome}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        <p className="suave" style={{ margin: 0 }} role="status">
          {!pesquisou
            ? 'Digite pelo menos 3 letras ou números.'
            : q.isFetching
              ? 'Procurando…'
              : achados.length > 50
                ? `Mostrando 50 de ${achados.length}. Escreva mais para achar.`
                : !achados.length
                  ? 'Ninguém encontrado. Para uma pessoa nova, use "Novo usuário".'
                  : 'O usuário sai da empresa atual e leva as mensagens, os atendimentos e os tickets dele.'}
        </p>
        {vincular.error ? <p className="erro">{mensagemErro(vincular.error)}</p> : null}
        <div className="linha">
          <button type="submit" className="botao primario" disabled={!ids.size || vincular.isPending}>
            {vincular.isPending ? 'Vinculando…' : ids.size > 1 ? `Vincular ${ids.size} usuários` : 'Vincular'}
          </button>
          <button type="button" className="botao" onClick={aoFechar}>
            Cancelar
          </button>
        </div>
      </form>
    </Modal>
  );
}
