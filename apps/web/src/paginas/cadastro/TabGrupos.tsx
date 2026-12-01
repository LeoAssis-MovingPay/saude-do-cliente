import { useState } from 'react';
import { useAssociarGrupo, useEmpresasCadastro, useGruposPendentes } from '../../api/consultas';
import { Carregando, Falha } from '../../componentes/Estado';
import { mensagemErro } from './comum';

/** Grupos de WhatsApp que chegaram (pelo Grok ou na ingestão) sem empresa. */
export function TabGrupos() {
  const { data, isLoading, error } = useGruposPendentes();
  const empresas = useEmpresasCadastro('', false);
  const associar = useAssociarGrupo();
  const [escolha, setEscolha] = useState<Record<string, string>>({});

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 20 }}>
      <p className="suave" style={{ margin: 0 }}>
        Grupos que o painel ainda não sabe de qual empresa são. Ao associar, as mensagens já recebidas desse
        grupo passam a contar para a empresa.
      </p>
      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}
      {data?.length === 0 && <p className="suave">Nenhum grupo pendente.</p>}
      {data?.map((g) => (
        <div key={g.jid} className="cartao linha entre">
          <div>
            <strong>{g.nome ?? 'Grupo sem nome'}</strong>
            <div className="suave" style={{ fontSize: 12 }}>
              {g.jid}
            </div>
          </div>
          <div className="linha">
            <select
              className="campo"
              aria-label={`Empresa do grupo ${g.nome ?? g.jid}`}
              value={escolha[g.jid] ?? ''}
              onChange={(e) => setEscolha({ ...escolha, [g.jid]: e.target.value })}
            >
              <option value="">Escolha a empresa</option>
              {empresas.data?.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="botao primario"
              disabled={!escolha[g.jid] || associar.isPending}
              onClick={() =>
                associar.mutate({ jid: g.jid, empresa_id: escolha[g.jid] as string, nome: g.nome })
              }
            >
              Associar
            </button>
          </div>
        </div>
      ))}
      {associar.error && <p className="erro">{mensagemErro(associar.error)}</p>}
    </div>
  );
}
