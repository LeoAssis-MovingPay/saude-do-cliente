import { type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { useEu } from '../../api/conta';
import {
  type ProblemaMassa,
  ROTULO_STATUS,
  idade,
  linkJira,
  useAtualizarMassa,
  useMassa,
} from '../../api/suporte';
import { Carregando, Falha } from '../../componentes/Estado';
import { mensagemErro } from '../../componentes/suporte/comum';

/** O mesmo assunto em muitos clientes no mesmo dia: resolve uma vez, responde todo mundo. */
export function Massa() {
  const q = useMassa();
  return (
    <>
      <header>
        <span className="suave" style={{ fontSize: 13 }}>
          Suporte
        </span>
        <h1>Problemas em massa</h1>
        <p className="suave" style={{ margin: '4px 0 0', maxWidth: 760 }}>
          Muitas demandas do mesmo assunto no dia viram problema em massa; com várias empresas diferentes, o
          painel já avisa que pode ser. Os limites ficam em <Link to="/suporte/regras">Regras</Link>. Demanda
          nova do assunto entra sozinha enquanto o problema estiver aberto.
        </p>
      </header>
      {q.isLoading ? (
        <Carregando />
      ) : q.error || !q.data ? (
        <Falha erro={q.error} />
      ) : !q.data.length ? (
        <section className="cartao logs-vazio">
          <strong>Nenhum problema em massa agora.</strong>
        </section>
      ) : (
        q.data.map((p) => <CartaoMassa key={p.id} p={p} />)
      )}
    </>
  );
}

function CartaoMassa({ p }: { p: ProblemaMassa }) {
  const eu = useEu();
  const atualizar = useAtualizarMassa();
  const [dsmm, setDsmm] = useState('');
  const aberto = p.status === 'aberto';
  const empresas = [...new Set(p.demandas.map((d) => d.empresa_nome).filter(Boolean))] as string[];
  const semDono = p.demandas.filter((d) => !d.dono_nome).length;
  const abertas = p.demandas.filter((d) => d.status !== 'concluida').length;
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    atualizar.mutate({ id: p.id, dsmm_chave: dsmm.trim().toUpperCase() }, { onSuccess: () => setDsmm('') });
  };
  return (
    <section className={`cartao cartao-massa ${p.nivel} ${p.status}`}>
      <div className="linha entre">
        <div className="linha" style={{ gap: 8 }}>
          <h2>{p.rotulo}</h2>
          <span className={`etiqueta ${!aberto ? 'tom-g' : p.nivel === 'massa' ? 'tom-r' : 'tom-a'}`}>
            {!aberto ? 'Resolvido' : p.nivel === 'massa' ? 'Em massa' : 'Possível'}
          </span>
          {p.dsmm_chave && (
            <a href={linkJira(p.dsmm_chave)} target="_blank" rel="noreferrer">
              {p.dsmm_chave} ↗
            </a>
          )}
        </div>
        <span className="suave">
          {aberto
            ? `começou há ${idade(p.criado_em)}`
            : `por ${p.resolvido_por ?? '—'}, há ${idade(p.resolvido_em ?? p.criado_em)}`}
        </span>
      </div>
      <p style={{ margin: 0 }}>
        <strong>{p.demandas.length}</strong> demandas de <strong>{empresas.length}</strong> empresa
        {empresas.length === 1 ? '' : 's'}
        {empresas.length ? `: ${empresas.join(', ')}` : ''}
      </p>
      <details>
        <summary>Ver demandas</summary>
        <ul className="demandas-massa">
          {p.demandas.map((d) => (
            <li key={d.id}>
              <Link to={`/suporte/demandas/${d.id}`}>{d.titulo}</Link>{' '}
              <span className="suave">
                {d.empresa_nome ?? 'Sem empresa'} · {ROTULO_STATUS[d.status]} · {d.dono_nome ?? 'sem dono'}
              </span>
            </li>
          ))}
        </ul>
      </details>
      {atualizar.error && <p className="erro">{mensagemErro(atualizar.error)}</p>}
      {aberto && (
        <div className="linha" style={{ gap: 8 }}>
          {!!semDono && eu.data && (
            <button
              type="button"
              className="botao"
              disabled={atualizar.isPending}
              onClick={() => atualizar.mutate({ id: p.id, dono_id: eu.data?.id ?? undefined })}
            >
              Pegar as {semDono} sem dono
            </button>
          )}
          <form className="linha" style={{ gap: 8 }} onSubmit={enviar}>
            <input
              className="campo"
              aria-label="DSMM para ligar em todas"
              placeholder="DSMM-123"
              style={{ width: 130 }}
              value={dsmm}
              onChange={(e) => setDsmm(e.target.value)}
            />
            <button type="submit" className="botao" disabled={!dsmm.trim() || atualizar.isPending}>
              Ligar DSMM em todas
            </button>
          </form>
          <span style={{ flex: 1 }} />
          <button
            type="button"
            className="botao"
            disabled={atualizar.isPending}
            onClick={() => atualizar.mutate({ id: p.id, status: 'resolvido' })}
          >
            Resolvido, falta avisar clientes
          </button>
          <button
            type="button"
            className="botao primario"
            disabled={atualizar.isPending}
            onClick={() => atualizar.mutate({ id: p.id, status: 'resolvido', concluir_demandas: true })}
          >
            Resolvido e concluir as {abertas}
          </button>
        </div>
      )}
    </section>
  );
}
