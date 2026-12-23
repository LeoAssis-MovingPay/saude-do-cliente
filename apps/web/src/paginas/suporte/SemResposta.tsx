import { Link, useNavigate } from 'react-router-dom';
import {
  type ConversaSemResposta,
  idade,
  useConversaViraDemanda,
  useDispensarConversa,
  useSemResposta,
} from '../../api/suporte';
import { Carregando, Falha } from '../../componentes/Estado';
import { Idade, SaudeRuim, mensagemErro } from '../../componentes/suporte/comum';

/** A foto fica velha quando a rotina do grok-servidor para: melhor avisar do que mostrar espera errada. */
export function AvisoFoto({
  d,
}: { d: { atualizado_em: string | null; rotina_parada: boolean; rotina_pausada: boolean } }) {
  const texto = !d.atualizado_em
    ? 'A rotina de demandas do grok-servidor ainda não mandou nenhuma conversa.'
    : d.rotina_pausada
      ? `A rotina está pausada em Regras. A lista é de ${idade(d.atualizado_em)} atrás.`
      : d.rotina_parada
        ? `A rotina de demandas do grok-servidor não manda conversas há ${idade(d.atualizado_em)}. A lista pode estar desatualizada.`
        : null;
  if (!texto) return null;
  return (
    <p className="aviso-leitura" role="note">
      {texto} <Link to="/suporte/regras">Ver regras</Link>
    </p>
  );
}

/** Conversas do WhatsApp em que o cliente falou por último, da maior espera para a menor. */
export function SemResposta() {
  const q = useSemResposta();
  return (
    <>
      <header>
        <span className="suave" style={{ fontSize: 13 }}>
          Suporte{q.data?.atualizado_em ? ` · lido há ${idade(q.data.atualizado_em)}` : ''}
        </span>
        <h1>Sem resposta</h1>
        <p className="suave" style={{ margin: '4px 0 0', maxWidth: 760 }}>
          Conversas em que o cliente falou por último. Quem espera há mais tempo vem primeiro. "Não precisa"
          tira da lista até o cliente escrever de novo.
        </p>
      </header>
      {q.isLoading ? (
        <Carregando />
      ) : q.error || !q.data ? (
        <Falha erro={q.error} />
      ) : (
        <>
          <AvisoFoto d={q.data} />
          {q.data.conversas.length ? (
            <section className="cartao lista-simples">
              {q.data.conversas.map((c) => (
                <LinhaConversa key={c.conversa_ref} c={c} />
              ))}
            </section>
          ) : (
            q.data.atualizado_em && (
              <section className="cartao logs-vazio">
                <strong>Todo mundo respondido.</strong>
              </section>
            )
          )}
        </>
      )}
    </>
  );
}

export function LinhaConversa({ c }: { c: ConversaSemResposta }) {
  const navegar = useNavigate();
  const dispensar = useDispensarConversa();
  const virar = useConversaViraDemanda();
  const erro = dispensar.error ?? virar.error;
  const ocupado = dispensar.isPending || virar.isPending;
  return (
    <article className="linha-simples">
      <div className="linha-simples-texto">
        <div className="linha" style={{ gap: 8 }}>
          <Idade desde={c.esperando_desde} rotulo="Esperando desde" />
          <strong>{c.empresa_nome ?? c.nome ?? 'Conversa sem nome'}</strong>
          <SaudeRuim faixa={c.empresa_faixa} />
        </div>
        {c.trecho && (
          <p>
            {c.autor ? `${c.autor}: ` : ''}
            {c.trecho}
          </p>
        )}
        {erro && <p className="erro">{mensagemErro(erro)}</p>}
      </div>
      <div className="linha linha-simples-acoes">
        {c.link && (
          <a href={c.link} target="_blank" rel="noreferrer">
            Responder ↗
          </a>
        )}
        <button
          type="button"
          className="botao botao-pequeno"
          disabled={ocupado}
          onClick={() => dispensar.mutate(c.conversa_ref)}
        >
          Não precisa
        </button>
        {c.demanda_id ? (
          <button
            type="button"
            className="botao botao-pequeno"
            onClick={() => navegar(`/suporte/demandas/${c.demanda_id}`)}
          >
            Ver demanda
          </button>
        ) : (
          <button
            type="button"
            className="botao botao-pequeno primario"
            disabled={ocupado}
            onClick={() =>
              virar.mutate(c.conversa_ref, { onSuccess: (d) => navegar(`/suporte/demandas/${d.id}`) })
            }
          >
            Virar demanda
          </button>
        )}
      </div>
    </article>
  );
}
