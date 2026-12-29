import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  type DemandaResumo,
  type PrioridadeDemanda,
  useAtualizarDemanda,
  useDemandas,
} from '../../api/suporte';
import { Carregando, Falha } from '../../componentes/Estado';
import {
  AvisoImpedimentos,
  BotaoConversa,
  Campo,
  Idade,
  PareceResolvida,
  SeletorDono,
  SeletorEmpresa,
  SeletorPrioridade,
  SeloOrigem,
  mensagemErro,
} from '../../componentes/suporte/comum';

/**
 * Triagem: o que chegou de fora (🎫 no Slack, pedido detectado pelo Grok no WhatsApp) e ainda não é trabalho.
 * Uma pessoa confere, liga à empresa, escolhe o dono e aceita — ou descarta. Nada some sem alguém decidir.
 */
export function Triagem() {
  const lista = useDemandas({ status: ['triagem'] });
  return (
    <>
      <header>
        <span className="suave" style={{ fontSize: 13 }}>
          Suporte
        </span>
        <h1>Triagem</h1>
        <p className="suave" style={{ margin: '4px 0 0', maxWidth: 760 }}>
          O que chegou pelo Slack, pelo Grok ou por caso crítico da Saúde e ainda não virou trabalho. Ligue à
          empresa, escolha o dono e aceite; sem dono, a demanda vai para "Sem dono" na Fila. Mais antigas
          primeiro.
        </p>
      </header>

      <AvisoImpedimentos />

      {lista.isLoading ? (
        <Carregando />
      ) : lista.error ? (
        <Falha erro={lista.error} />
      ) : !lista.data?.length ? (
        <section className="cartao logs-vazio">
          <strong>Triagem zerada.</strong>
          <span className="suave">
            Demandas entram aqui com <code>POST /api/v1/suporte/demandas</code> usando um token com o escopo{' '}
            <code>suporte:write</code> (Grok, reação 🎫 no Slack). Veja <code>docs/suporte.md</code>.
          </span>
        </section>
      ) : (
        <div className="lista-triagem">
          {[...lista.data]
            .sort((a, b) => a.criado_em.localeCompare(b.criado_em))
            .map((d) => (
              <ItemTriagem key={d.id} d={d} />
            ))}
        </div>
      )}
    </>
  );
}

function ItemTriagem({ d }: { d: DemandaResumo }) {
  const atualizar = useAtualizarDemanda();
  const [empresa, setEmpresa] = useState(d.empresa_id ?? '');
  const [dono, setDono] = useState(d.dono_id ?? '');
  const [prioridade, setPrioridade] = useState<PrioridadeDemanda>(d.prioridade);

  const aceitar = () =>
    atualizar.mutate({
      id: d.id,
      status: dono ? 'em_andamento' : 'sem_dono',
      dono_id: dono || null,
      empresa_id: empresa || null,
      prioridade,
    });

  return (
    <article className="cartao item-triagem">
      <div className="linha entre" style={{ gap: 8 }}>
        <div className="linha" style={{ gap: 8 }}>
          <SeloOrigem origem={d.origem} />
          <Idade desde={d.criado_em} rotulo="Chegou em" />
          {d.solicitante && <span className="suave">pedido por {d.solicitante}</span>}
        </div>
        <div className="linha" style={{ gap: 8 }}>
          <Link className="botao botao-pequeno" to={`/suporte/demandas/${d.id}`}>
            Detalhes
          </Link>
          {d.origem_link && <BotaoConversa link={d.origem_link} />}
        </div>
      </div>
      <div>
        <h2>{d.titulo}</h2>
        {d.resumo && <p className="descricao-demanda">{d.resumo}</p>}
        {(d.assunto || d.problema_id) && (
          <div className="linha" style={{ gap: 6, marginTop: 6 }}>
            {d.assunto && <span className="etiqueta tom-cinza">{d.assunto_rotulo ?? d.assunto}</span>}
            {d.problema_id && (
              <Link to="/suporte/massa" className="etiqueta tom-a">
                Em massa →
              </Link>
            )}
          </div>
        )}
      </div>
      {d.encerrar_motivo && <PareceResolvida id={d.id} motivo={d.encerrar_motivo} />}
      <div className="triagem-decisao">
        <Campo
          rotulo="Empresa"
          render={(id) => <SeletorEmpresa id={id} valor={empresa} aoMudar={setEmpresa} />}
        />
        <Campo rotulo="Dono" render={(id) => <SeletorDono id={id} valor={dono} aoMudar={setDono} />} />
        <Campo
          rotulo="Prioridade"
          render={(id) => <SeletorPrioridade id={id} valor={prioridade} aoMudar={setPrioridade} />}
        />
        <div className="triagem-botoes">
          <button
            type="button"
            className="botao perigo"
            disabled={atualizar.isPending}
            onClick={() => atualizar.mutate({ id: d.id, status: 'descartada' })}
          >
            Descartar
          </button>
          <button type="button" className="botao primario" disabled={atualizar.isPending} onClick={aceitar}>
            {dono ? 'Aceitar e atribuir' : 'Aceitar sem dono'}
          </button>
        </div>
      </div>
      {atualizar.error && <p className="erro">{mensagemErro(atualizar.error)}</p>}
    </article>
  );
}
