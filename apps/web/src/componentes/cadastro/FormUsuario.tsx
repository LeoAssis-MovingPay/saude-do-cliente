import { useState } from 'react';
import { useEmpresasCadastro, useExcluirUsuario, useSalvarUsuario } from '../../api/consultas';
import { Campo, mensagemErro } from '../../paginas/cadastro/comum';
import { Modal } from './Modal';
import { ZonaExclusao } from './ZonaExclusao';

export interface DadosUsuario {
  id?: string;
  empresa_id: string;
  nome: string;
  area: string | null;
  telefone: string | null;
  email: string | null;
  jira_account_id: string | null;
  chatwoot_contact_id: number | null;
  ativo: boolean;
  interno?: boolean;
}

interface Props {
  usuario?: DadosUsuario;
  /** Empresa já escolhida para um usuário novo. */
  empresaId?: string;
  aoFechar: () => void;
  aoExcluir?: (empresaId: string) => void;
}

/** Criar, editar e excluir usuário numa janela. Usado no Cadastro, no card da empresa e no card do usuário. */
export function FormUsuario({ usuario, empresaId, aoFechar, aoExcluir }: Props) {
  const [d, setD] = useState({
    empresa_id: usuario?.empresa_id ?? empresaId ?? '',
    nome: usuario?.nome ?? '',
    area: usuario?.area ?? '',
    telefone: usuario?.telefone ?? '',
    email: usuario?.email ?? '',
    jira_account_id: usuario?.jira_account_id ?? '',
    chatwoot_contact_id: usuario?.chatwoot_contact_id ? String(usuario.chatwoot_contact_id) : '',
    ativo: usuario?.ativo ?? true,
    interno: usuario?.interno ?? false,
  });
  const empresas = useEmpresasCadastro('', false);
  const salvar = useSalvarUsuario();
  const excluir = useExcluirUsuario();
  const mudar = (k: keyof typeof d) => (v: string | boolean) => setD((s) => ({ ...s, [k]: v }));

  return (
    <Modal titulo={usuario?.id ? `Editar ${usuario.nome}` : 'Novo usuário'} aoFechar={aoFechar}>
      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        onSubmit={(ev) => {
          ev.preventDefault();
          salvar.mutate(
            {
              id: usuario?.id,
              dados: {
                ...d,
                // tela que não carregou o campo não deve desmarcar quem é interno
                interno: usuario && usuario.interno === undefined ? undefined : d.interno,
                chatwoot_contact_id: d.chatwoot_contact_id ? Number(d.chatwoot_contact_id) : null,
              },
            },
            { onSuccess: aoFechar },
          );
        }}
      >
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
              value={d.empresa_id}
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
          <Campo rotulo="Nome" valor={d.nome} aoMudar={mudar('nome')} obrigatorio />
          <Campo rotulo="Área" valor={d.area} aoMudar={mudar('area')} />
          <Campo rotulo="WhatsApp" valor={d.telefone} aoMudar={mudar('telefone')} dica="(11) 99999-0001" />
          <Campo rotulo="E-mail" valor={d.email} aoMudar={mudar('email')} tipo="email" />
          <Campo rotulo="Conta Jira" valor={d.jira_account_id} aoMudar={mudar('jira_account_id')} />
          <Campo
            rotulo="Contato Chatwoot (id)"
            valor={d.chatwoot_contact_id}
            aoMudar={mudar('chatwoot_contact_id')}
          />
        </div>
        <div className="linha" style={{ gap: 20 }}>
          <label className="linha" style={{ gap: 6 }}>
            <input type="checkbox" checked={d.ativo} onChange={(e) => mudar('ativo')(e.target.checked)} />{' '}
            Ativo
          </label>
          <label className="linha" style={{ gap: 6 }} title="Pessoa da MovingPay (teste, homologação)">
            <input type="checkbox" checked={d.interno} onChange={(e) => mudar('interno')(e.target.checked)} />{' '}
            Interno (não pesa na saúde da empresa)
          </label>
        </div>
        {salvar.error ? <p className="erro">{mensagemErro(salvar.error)}</p> : null}
        <div className="linha">
          <button type="submit" className="botao primario" disabled={salvar.isPending}>
            Salvar
          </button>
          <button type="button" className="botao" onClick={aoFechar}>
            Cancelar
          </button>
        </div>
      </form>
      {usuario?.id && (
        <ZonaExclusao
          oQue="usuário"
          nome={usuario.nome}
          consequencias={[
            'O score individual e os ajustes manuais dele são apagados.',
            'Mensagens, atendimentos e tickets dele continuam contando para a empresa, como “sem vínculo”.',
          ]}
          pendente={excluir.isPending}
          erro={excluir.error}
          aoExcluir={(confirmacao) =>
            excluir.mutate(
              { id: usuario.id as string, confirmacao },
              {
                onSuccess: () => {
                  aoFechar();
                  aoExcluir?.(usuario.empresa_id);
                },
              },
            )
          }
        />
      )}
    </Modal>
  );
}
