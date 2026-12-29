import { useState } from 'react';
import { useExcluirEmpresa, useSalvarEmpresa } from '../../api/consultas';
import { Campo, mensagemErro } from '../../paginas/cadastro/comum';
import { Modal } from './Modal';
import { ZonaExclusao } from './ZonaExclusao';

export interface DadosEmpresa {
  id?: string;
  nome: string;
  customer_id: string | null;
  cnpj: string | null;
  responsavel: string | null;
  jira_organizacao: string | null;
  ativo: boolean;
  /** Da própria MovingPay (teste, homologação, grupo interno). */
  interna?: boolean;
  nao_usa_ur?: boolean;
}

interface Props {
  empresa?: DadosEmpresa;
  aoFechar: () => void;
  /** Chamado depois de excluir (ex.: voltar para a lista). */
  aoExcluir?: () => void;
}

/** Criar, editar e excluir empresa numa janela. Usado na tela de Cadastro e no card da empresa. */
export function FormEmpresa({ empresa, aoFechar, aoExcluir }: Props) {
  const [d, setD] = useState({
    nome: empresa?.nome ?? '',
    customer_id: empresa?.customer_id ?? '',
    cnpj: empresa?.cnpj ?? '',
    responsavel: empresa?.responsavel ?? '',
    jira_organizacao: empresa?.jira_organizacao ?? '',
    ativo: empresa?.ativo ?? true,
    // empresa sem o campo carregado: undefined não vai no PUT, e a API não mexe
    interna: empresa ? empresa.interna : false,
    nao_usa_ur: empresa ? empresa.nao_usa_ur : false,
  });
  const salvar = useSalvarEmpresa();
  const excluir = useExcluirEmpresa();
  const mudar = (k: keyof typeof d) => (v: string | boolean) => setD((s) => ({ ...s, [k]: v }));

  return (
    <Modal titulo={empresa?.id ? `Editar ${empresa.nome}` : 'Nova empresa'} aoFechar={aoFechar}>
      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        onSubmit={(ev) => {
          ev.preventDefault();
          salvar.mutate({ id: empresa?.id, dados: d }, { onSuccess: aoFechar });
        }}
      >
        <div className="linha" style={{ alignItems: 'flex-end' }}>
          <Campo rotulo="Nome" valor={d.nome} aoMudar={mudar('nome')} obrigatorio />
          <Campo
            rotulo="customers_id"
            valor={d.customer_id}
            aoMudar={mudar('customer_id')}
            dica="id no sistema MovingPay"
          />
          <Campo rotulo="CNPJ" valor={d.cnpj} aoMudar={mudar('cnpj')} />
          <Campo
            rotulo="Organização no Jira"
            valor={d.jira_organizacao}
            aoMudar={mudar('jira_organizacao')}
          />
        </div>
        <label className="linha" style={{ gap: 6 }}>
          <input type="checkbox" checked={d.ativo} onChange={(e) => mudar('ativo')(e.target.checked)} /> Ativa
        </label>
        <label className="linha" style={{ gap: 6 }}>
          <input type="checkbox" checked={!!d.interna} onChange={(e) => mudar('interna')(e.target.checked)} />{' '}
          Interna da MovingPay
          <span className="suave" style={{ fontSize: 12 }}>
            (teste, homologação, grupo interno: sai da lista principal, da visão geral e da prioridade)
          </span>
        </label>
        <label className="linha" style={{ gap: 6 }}>
          <input
            type="checkbox"
            checked={!!d.nao_usa_ur}
            onChange={(e) => mudar('nao_usa_ur')(e.target.checked)}
          />{' '}
          Não usa UR
          <span className="suave" style={{ fontSize: 12 }}>
            (sai da Registradora: sem nota, sem caso crítico e sem desconto na saúde)
          </span>
        </label>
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
      {empresa?.id && (
        <ZonaExclusao
          oQue="empresa"
          nome={empresa.nome}
          consequencias={[
            'Os usuários desta empresa também são excluídos.',
            'Atritos, notas, ajustes e o histórico de score dela são apagados.',
            'Mensagens e tickets continuam no banco, mas sem empresa; os grupos voltam para “Grupos pendentes”.',
          ]}
          pendente={excluir.isPending}
          erro={excluir.error}
          aoExcluir={(confirmacao) =>
            excluir.mutate(
              { id: empresa.id as string, confirmacao },
              {
                onSuccess: () => {
                  aoFechar();
                  aoExcluir?.();
                },
              },
            )
          }
        />
      )}
    </Modal>
  );
}
