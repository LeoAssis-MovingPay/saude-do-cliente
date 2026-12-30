import { useState } from 'react';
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
import { ModalDsmm } from '../../componentes/suporte/ModalDsmm';
import { SeloPrioridade, mensagemErro } from '../../componentes/suporte/comum';

const ABAS = [
  ['aberto', 'Abertos', 'Nenhum problema em massa agora.'],
  ['arquivado', 'Arquivados', 'Nada arquivado nos últimos 90 dias.'],
  ['descartado', 'Descartados', 'Nenhum assunto descartado.'],
] as const;

/** O mesmo assunto em muitos clientes: um dono, uma DSMM, e depois arquivar para ver se volta. */
export function Massa() {
  const q = useMassa();
  const [aba, setAba] = useState<ProblemaMassa['status']>('aberto');
  const de = (s: string) => q.data?.filter((p) => p.status === s) ?? [];
  return (
    <>
      <header>
        <span className="suave" style={{ fontSize: 13 }}>
          Suporte
        </span>
        <h1>Problemas em massa</h1>
        <p className="suave" style={{ margin: '4px 0 0', maxWidth: 760 }}>
          O mesmo assunto em muitas demandas ou em várias empresas no mesmo dia. Os limites ficam em{' '}
          <Link to="/suporte/regras">Regras</Link>. Arquivado, o painel continua de olho: se passar do limite
          de novo, ele reabre e avisa.
        </p>
      </header>
      {q.isLoading ? (
        <Carregando />
      ) : q.error || !q.data ? (
        <Falha erro={q.error} />
      ) : (
        <>
          <div className="segmentado" role="group" aria-label="Situação" style={{ alignSelf: 'flex-start' }}>
            {ABAS.map(([s, nome]) => (
              <button key={s} type="button" aria-pressed={aba === s} onClick={() => setAba(s)}>
                {nome} ({de(s).length})
              </button>
            ))}
          </div>
          {!de(aba).length && (
            <section className="cartao logs-vazio">
              <strong>{ABAS.find(([s]) => s === aba)?.[2]}</strong>
            </section>
          )}
          {de(aba).map((p) => (
            <CartaoMassa key={p.id} p={p} todos={q.data} />
          ))}
        </>
      )}
    </>
  );
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function CartaoMassa({ p, todos }: { p: ProblemaMassa; todos: ProblemaMassa[] }) {
  const eu = useEu();
  const atualizar = useAtualizarMassa();
  const [painel, setPainel] = useState<'' | 'arquivar' | 'descartar' | 'vincular'>('');
  const [dsmm, setDsmm] = useState(false);
  const aberto = p.status === 'aberto';
  const principal = p.vinculado_a ? todos.find((x) => x.id === p.vinculado_a) : undefined;
  const vinculados = todos.filter((x) => x.vinculado_a === p.id);
  // um vinculado leva ao principal dele, então só os principais aparecem para escolher
  const alvos = todos.filter((x) => x.id !== p.id && x.status !== 'descartado' && !x.vinculado_a);
  const empresas = [...new Set(p.demandas.map((d) => d.empresa_nome).filter(Boolean))] as string[];
  const vivas = p.demandas.filter((d) => d.status !== 'concluida');
  const semDono = vivas.filter((d) => !d.dono_nome).length;
  const meu = !!eu.data && p.dono_id === eu.data.id;
  const mudar = (m: Omit<Parameters<typeof atualizar.mutate>[0], 'id'>) =>
    atualizar.mutate({ id: p.id, ...m }, { onSuccess: () => setPainel('') });

  return (
    <section className={`cartao cartao-massa ${p.nivel} ${p.status}`}>
      <div className="linha entre">
        <div className="linha" style={{ gap: 8 }}>
          <h2>{p.rotulo}</h2>
          {aberto && (
            <span className={`etiqueta ${p.nivel === 'massa' ? 'tom-r' : 'tom-a'}`}>
              {p.nivel === 'massa' ? 'Em massa' : 'Possível'}
            </span>
          )}
          {p.voltas > 0 && (
            <span className="etiqueta tom-roxo" title={p.voltou_em ? `Voltou há ${idade(p.voltou_em)}` : ''}>
              Voltou {p.voltas === 1 ? '1 vez' : `${p.voltas} vezes`}
            </span>
          )}
          {p.dsmm_chave && (
            <a href={linkJira(p.dsmm_chave)} target="_blank" rel="noreferrer">
              {p.dsmm_chave} ↗
            </a>
          )}
        </div>
        <span className="suave">
          {aberto
            ? `começou há ${idade(p.criado_em)}`
            : `${p.status === 'arquivado' ? 'arquivado' : 'descartado'} por ${p.resolvido_por ?? '—'}, há ${idade(p.resolvido_em ?? p.criado_em)}`}
        </span>
      </div>
      <p style={{ margin: 0 }}>
        <strong>{plural(p.demandas.length, 'demanda', 'demandas')}</strong> de{' '}
        <strong>{plural(empresas.length, 'empresa', 'empresas')}</strong>
        {empresas.length ? `: ${empresas.join(', ')}` : ''}. Dono:{' '}
        <strong>{p.dono_nome ? (meu ? `${p.dono_nome} (você)` : p.dono_nome) : 'ninguém ainda'}</strong>.
      </p>
      {p.observacao && <p className="suave observacao-massa">{p.observacao}</p>}
      {vinculados.length > 0 && (
        <div className="vinculados-massa">
          <strong>Mesma causa, com outro assunto:</strong>
          <ul>
            {vinculados.map((v) => (
              <li key={v.id}>
                {v.rotulo}{' '}
                <span className="suave">
                  {plural(v.demandas.length, 'demanda', 'demandas')}, começou há {idade(v.criado_em)}
                </span>
                <button
                  type="button"
                  className="botao-link"
                  disabled={atualizar.isPending}
                  onClick={() => atualizar.mutate({ id: v.id, vinculado_a: null })}
                >
                  Desvincular
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.vinculado_a && (
        <p style={{ margin: 0 }}>
          Vinculado a <strong>{principal?.rotulo ?? 'outro problema'}</strong>
          {principal && ` (${principal.status === 'aberto' ? 'aberto' : 'arquivado'})`}. Demanda nova deste
          assunto conta lá.
        </p>
      )}
      {p.status === 'arquivado' && !p.vinculado_a && (
        <p className="suave" style={{ margin: 0 }}>
          {p.depois?.demandas
            ? `Desde que foi arquivado, ${p.depois.demandas === 1 ? 'chegou 1 demanda' : `chegaram ${p.depois.demandas} demandas`} deste assunto${p.depois.empresas ? `, de ${plural(p.depois.empresas, 'empresa', 'empresas')}` : ''}. Ainda abaixo do limite.`
            : 'Nenhuma demanda nova deste assunto desde que foi arquivado.'}
        </p>
      )}
      {p.status === 'descartado' && (
        <p className="suave" style={{ margin: 0 }}>
          Este assunto não vira mais problema em massa. As demandas continuam separadas na Triagem e na Fila.
        </p>
      )}
      <details open={aberto && p.demandas.length <= 5}>
        <summary>Ver demandas</summary>
        <ul className="demandas-massa">
          {p.demandas.map((d) => (
            <li key={d.id}>
              <Link to={`/suporte/demandas/${d.id}`}>{d.titulo}</Link>{' '}
              <span className="suave">
                {d.empresa_nome ?? 'Sem empresa'} · {ROTULO_STATUS[d.status]} · {d.dono_nome ?? 'sem dono'} ·
                há {idade(d.criado_em)}
              </span>{' '}
              <SeloPrioridade prioridade={d.prioridade} />
              {d.resumo && <div className="suave resumo-massa">{d.resumo}</div>}
            </li>
          ))}
        </ul>
      </details>
      {atualizar.error && <p className="erro">{mensagemErro(atualizar.error)}</p>}

      {painel === 'vincular' ? (
        <Vincular
          alvos={alvos}
          ocupado={atualizar.isPending}
          aoCancelar={() => setPainel('')}
          aoConfirmar={(alvo) => mudar({ vinculado_a: alvo })}
        />
      ) : painel ? (
        <Confirmar
          acao={painel}
          abertas={vivas.length}
          ocupado={atualizar.isPending}
          aoCancelar={() => setPainel('')}
          aoConfirmar={(observacao, concluir) =>
            mudar({
              status: painel === 'arquivar' ? 'arquivado' : 'descartado',
              observacao: observacao || null,
              ...(concluir ? { concluir_demandas: true } : {}),
            })
          }
        />
      ) : aberto ? (
        <div className="linha" style={{ gap: 8 }}>
          {eu.data?.id && (!meu || semDono > 0) && (
            <button
              type="button"
              className="botao primario"
              disabled={atualizar.isPending}
              title={semDono ? `Você assume o problema e as ${semDono} demandas sem dono` : undefined}
              onClick={() => mudar({ dono_id: eu.data?.id ?? undefined })}
            >
              {meu ? `Pegar as ${semDono} sem dono` : 'Virar dono'}
            </button>
          )}
          {!p.dsmm_chave && (
            <button type="button" className="botao" onClick={() => setDsmm(true)}>
              Abrir ou ligar DSMM
            </button>
          )}
          <button type="button" className="botao" onClick={() => setPainel('arquivar')}>
            Arquivar
          </button>
          <button type="button" className="botao perigo" onClick={() => setPainel('descartar')}>
            Descartar
          </button>
        </div>
      ) : (
        <div className="linha" style={{ gap: 8 }}>
          {p.status === 'descartado' && (
            <button
              type="button"
              className="botao"
              disabled={atualizar.isPending}
              onClick={() => mudar({ status: 'arquivado' })}
            >
              Voltar a vigiar
            </button>
          )}
          {p.status === 'arquivado' &&
            (p.vinculado_a ? (
              <button
                type="button"
                className="botao"
                disabled={atualizar.isPending}
                onClick={() => mudar({ vinculado_a: null })}
              >
                Desvincular
              </button>
            ) : (
              <button
                type="button"
                className="botao"
                disabled={!alvos.length}
                title={alvos.length ? undefined : 'Não há outro problema aberto ou arquivado'}
                onClick={() => setPainel('vincular')}
              >
                Vincular a outro
              </button>
            ))}
          <button
            type="button"
            className="botao"
            disabled={atualizar.isPending}
            onClick={() => mudar({ status: 'aberto' })}
          >
            Reabrir
          </button>
        </div>
      )}
      {dsmm && <ModalDsmm alvo={{ tipo: 'massa', id: p.id }} aoFechar={() => setDsmm(false)} />}
    </section>
  );
}

function Vincular({
  alvos,
  ocupado,
  aoCancelar,
  aoConfirmar,
}: {
  alvos: ProblemaMassa[];
  ocupado: boolean;
  aoCancelar: () => void;
  aoConfirmar: (alvo: string) => void;
}) {
  const [alvo, setAlvo] = useState('');
  const grupos = [
    ['Acontecendo agora', alvos.filter((a) => a.status === 'aberto')],
    ['Já aconteceram', alvos.filter((a) => a.status === 'arquivado')],
  ] as const;
  return (
    <form
      className="confirmar-massa"
      onSubmit={(e) => {
        e.preventDefault();
        if (alvo) aoConfirmar(alvo);
      }}
    >
      <p style={{ margin: 0 }}>
        <strong>Vincular:</strong> é a mesma causa, só apareceu com outro assunto. Este continua arquivado, e
        demanda nova dele passa a contar no problema escolhido.
      </p>
      <label className="rotulo-campo">
        Vincular a
        <select className="campo" required value={alvo} onChange={(e) => setAlvo(e.target.value)}>
          <option value="">Selecione</option>
          {grupos.map(
            ([nome, lista]) =>
              lista.length > 0 && (
                <optgroup key={nome} label={nome}>
                  {lista.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.rotulo} ({plural(a.demandas.length, 'demanda', 'demandas')}, há {idade(a.criado_em)})
                    </option>
                  ))}
                </optgroup>
              ),
          )}
        </select>
      </label>
      <div className="linha" style={{ gap: 8 }}>
        <button type="submit" className="botao primario" disabled={!alvo || ocupado}>
          Vincular
        </button>
        <button type="button" className="botao" onClick={aoCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function Confirmar({
  acao,
  abertas,
  ocupado,
  aoCancelar,
  aoConfirmar,
}: {
  acao: 'arquivar' | 'descartar';
  abertas: number;
  ocupado: boolean;
  aoCancelar: () => void;
  aoConfirmar: (observacao: string, concluir: boolean) => void;
}) {
  const [texto, setTexto] = useState('');
  const [concluir, setConcluir] = useState(false);
  const arquivar = acao === 'arquivar';
  return (
    <form
      className="confirmar-massa"
      onSubmit={(e) => {
        e.preventDefault();
        aoConfirmar(texto.trim(), concluir);
      }}
    >
      <p style={{ margin: 0 }}>
        {arquivar ? (
          <>
            <strong>Arquivar:</strong> acabou por agora. Se o assunto passar do limite de novo, o problema
            reabre com a marca "Voltou" e o time recebe um aviso.
          </>
        ) : (
          <>
            <strong>Descartar:</strong> não é o mesmo problema. As demandas continuam abertas, cada uma por
            si, e este assunto para de avisar até alguém voltar atrás.
          </>
        )}
      </p>
      <label className="rotulo-campo">
        {arquivar ? 'O que resolveu (opcional)' : 'Por que não é (opcional)'}
        <input className="campo" maxLength={500} value={texto} onChange={(e) => setTexto(e.target.value)} />
      </label>
      {arquivar && abertas > 0 && (
        <label className="linha" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <input type="checkbox" checked={concluir} onChange={(e) => setConcluir(e.target.checked)} />
          Concluir também {abertas === 1 ? 'a demanda aberta' : `as ${abertas} demandas abertas`}
        </label>
      )}
      <div className="linha" style={{ gap: 8 }}>
        <button type="submit" className="botao primario" disabled={ocupado}>
          {arquivar ? 'Arquivar' : 'Descartar'}
        </button>
        <button type="button" className="botao" onClick={aoCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
