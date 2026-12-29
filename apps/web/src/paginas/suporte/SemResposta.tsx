import { Link, useNavigate } from 'react-router-dom';
import {
  type ConversaEncerrada,
  type ConversaSemResposta,
  idade,
  useConversaViraDemanda,
  useDispensarConversa,
  useReabrirConversa,
  useSemResposta,
} from '../../api/suporte';
import { Carregando, Falha } from '../../componentes/Estado';
import { BotaoConversa, Idade, SaudeRuim, mensagemErro } from '../../componentes/suporte/comum';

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
          {!!q.data.encerradas.length && <Encerradas itens={q.data.encerradas} />}
        </>
      )}
    </>
  );
}

const ROTULO_MOTIVO = {
  respondida: 'Respondida',
  agradecimento: 'Não pedia nada',
  antiga: 'Muito antiga',
  apagada: 'Apagada',
};

/** O que a rotina tirou da lista, com o porquê. Errou? Volta com um clique, e ela não tira de novo. */
function Encerradas({ itens }: { itens: ConversaEncerrada[] }) {
  const reabrir = useReabrirConversa();
  return (
    <details className="cartao encerradas">
      <summary>Encerradas pela rotina nos últimos 7 dias ({itens.length})</summary>
      <div className="lista-simples">
        {reabrir.error && <p className="erro">{mensagemErro(reabrir.error)}</p>}
        {itens.map((c) => (
          <article key={c.conversa_ref} className="linha-simples">
            <div className="linha-simples-texto">
              <div className="linha" style={{ gap: 8 }}>
                <span className="etiqueta tom-g">{ROTULO_MOTIVO[c.encerrada_motivo]}</span>
                <strong>{c.empresa_nome ?? c.nome ?? 'Conversa sem nome'}</strong>
                <span className="suave">há {idade(c.encerrada_em)}</span>
              </div>
              <p>{c.encerrada_texto}</p>
              {c.trecho && (
                <p className="suave">
                  Esperava desde: {c.autor ? `${c.autor}: ` : ''}
                  {c.trecho}
                </p>
              )}
            </div>
            <div className="linha linha-simples-acoes">
              {c.link && c.encerrada_motivo !== 'apagada' && <BotaoConversa link={c.link} />}
              <button
                type="button"
                className="botao botao-pequeno"
                disabled={reabrir.isPending}
                onClick={() => reabrir.mutate(c.conversa_ref)}
              >
                Voltar para a lista
              </button>
            </div>
          </article>
        ))}
      </div>
    </details>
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
        {c.link && <BotaoConversa link={c.link} rotulo="Responder" />}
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
