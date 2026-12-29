import { type FormEvent, useState } from 'react';
import {
  type AlvoDsmm,
  type NovaDsmm,
  type PreparoDsmm,
  linkJira,
  useAbrirDsmm,
  useAtualizarDemanda,
  useAtualizarMassa,
  usePreparoDsmm,
} from '../../api/suporte';
import { Carregando, Falha } from '../Estado';
import { Modal } from '../cadastro/Modal';
import { Campo, SeletorPrioridade, mensagemErro } from './comum';

/** Abrir DSMM com tudo preenchido pela demanda, ou ligar a uma que já existe. Nada vai ao Jira sem o clique final. */
export function ModalDsmm({ alvo, aoFechar }: { alvo: AlvoDsmm; aoFechar: () => void }) {
  const q = usePreparoDsmm(alvo);
  return (
    <Modal
      titulo={alvo.tipo === 'massa' ? 'DSMM para todos os clientes' : 'DSMM desta demanda'}
      aoFechar={aoFechar}
      largura={820}
    >
      {q.isLoading ? (
        <Carregando />
      ) : q.error || !q.data ? (
        <Falha erro={q.error} />
      ) : (
        <Formulario alvo={alvo} p={q.data} aoFechar={aoFechar} />
      )}
    </Modal>
  );
}

const SECOES = [
  ['contexto', 'Contexto', 4],
  ['problema', 'Problema', 4],
  ['como_replicar', 'Como replicar', 3],
  ['evidencias', 'Evidências', 5],
  ['observacoes', 'Observações', 3],
] as const;

function Formulario({ alvo, p, aoFechar }: { alvo: AlvoDsmm; p: PreparoDsmm; aoFechar: () => void }) {
  const [d, setD] = useState<NovaDsmm>(p.rascunho);
  const [chave, setChave] = useState('');
  const abrir = useAbrirDsmm();
  const daDemanda = useAtualizarDemanda();
  const daMassa = useAtualizarMassa();
  const atualizar = alvo.tipo === 'massa' ? daMassa : daDemanda;
  const mudar = (campos: Partial<NovaDsmm>) => setD((x) => ({ ...x, ...campos }));
  const ligar = (dsmm_chave: string) =>
    atualizar.mutate({ id: alvo.id, dsmm_chave }, { onSuccess: aoFechar });
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    abrir.mutate({ alvo, ...d }, { onSuccess: aoFechar });
  };
  const sups = p.tickets.filter((t) => t.area === 'suporte');

  return (
    <>
      <section className="dsmm-existente">
        <h3>{p.parecidas.length ? 'Já existe alguma parecida?' : 'Já existe uma DSMM para isso?'}</h3>
        {p.parecidas.map((x) => (
          <div key={x.chave} className="linha entre dsmm-parecida">
            <span>
              <a href={linkJira(x.chave)} target="_blank" rel="noreferrer">
                {x.chave}
              </a>{' '}
              {x.resumo} <span className="suave">· {x.status_jira ?? x.status}</span>
            </span>
            <button
              type="button"
              className="botao botao-pequeno"
              disabled={atualizar.isPending}
              onClick={() => ligar(x.chave)}
            >
              Ligar a esta
            </button>
          </div>
        ))}
        <form
          className="linha"
          style={{ gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            ligar(chave.trim().toUpperCase());
          }}
        >
          <input
            className="campo"
            aria-label="Chave da DSMM"
            placeholder="DSMM-123"
            style={{ width: 160 }}
            value={chave}
            onChange={(e) => setChave(e.target.value)}
          />
          <button type="submit" className="botao" disabled={!chave.trim() || atualizar.isPending}>
            Ligar pela chave
          </button>
          {atualizar.error && <span className="erro">{mensagemErro(atualizar.error)}</span>}
        </form>
        {!!sups.length && (
          <p className="suave" style={{ margin: 0 }}>
            SUP abertos desta empresa:{' '}
            {sups.map((t, i) => (
              <span key={t.chave}>
                {i ? ', ' : ''}
                <a href={linkJira(t.chave)} target="_blank" rel="noreferrer" title={t.resumo ?? undefined}>
                  {t.chave}
                </a>
              </span>
            ))}
          </p>
        )}
      </section>

      <form onSubmit={enviar} className="form-suporte">
        <h3 style={{ margin: 0 }}>Abrir uma nova</h3>
        {!p.jira_configurado && (
          <p className="aviso-leitura" role="note">
            O painel ainda não tem acesso para criar no Jira. Falta <code>JIRA_EMAIL</code> e{' '}
            <code>JIRA_API_TOKEN</code> no .env. Dá para copiar o texto daqui e ligar pela chave acima.
          </p>
        )}
        <label className="rotulo-campo">
          Título
          <input
            className="campo"
            required
            minLength={5}
            maxLength={250}
            value={d.titulo}
            onChange={(e) => mudar({ titulo: e.target.value })}
          />
        </label>
        <div className="grade" style={{ ['--min' as string]: '200px' }}>
          <Campo
            rotulo="Tipo"
            render={(id) => (
              <select
                id={id}
                className="campo"
                value={d.tipo}
                onChange={(e) => mudar({ tipo: e.target.value as NovaDsmm['tipo'] })}
              >
                <option value="bug">Bug</option>
                <option value="melhoria">Melhoria</option>
              </select>
            )}
          />
          <Campo
            rotulo="Prioridade"
            render={(id) => (
              <SeletorPrioridade
                id={id}
                valor={d.prioridade}
                aoMudar={(prioridade) => mudar({ prioridade })}
              />
            )}
          />
        </div>
        {SECOES.map(([campo, rotulo, linhas]) => (
          <label key={campo} className="rotulo-campo">
            {rotulo}
            <textarea
              className="campo area"
              rows={linhas}
              required={campo === 'problema'}
              value={d[campo]}
              onChange={(e) => mudar({ [campo]: e.target.value })}
            />
          </label>
        ))}
        <p className="suave" style={{ margin: 0 }}>
          Confira antes de criar: tire dado de cartão, senha ou documento que tenha vindo na conversa.
        </p>
        {abrir.error && <p className="erro">{mensagemErro(abrir.error)}</p>}
        <div className="linha" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="botao" onClick={aoFechar}>
            Cancelar
          </button>
          <button type="submit" className="botao primario" disabled={!p.jira_configurado || abrir.isPending}>
            {abrir.isPending ? 'Criando no Jira…' : 'Criar no Jira'}
          </button>
        </div>
      </form>
    </>
  );
}
