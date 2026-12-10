import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  type Impedimento,
  ROTULO_STATUS,
  ROTULO_STATUS_IMPEDIMENTO,
  ROTULO_TIPO_IMPEDIMENTO,
  useAtualizarImpedimento,
  useImpedimentos,
  useIndicadoresImpedimentos,
  useRecorrencia,
} from '../../api/suporte';
import { Carregando, Falha } from '../../componentes/Estado';
import { Modal } from '../../componentes/cadastro/Modal';
import { ModalNovoImpedimento, mensagemErro } from '../../componentes/suporte/comum';

const horas = (h: number) =>
  h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(h < 10 ? 1 : 0)} h` : `${Math.round(h / 24)} d`;
const data = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * Impedimentos: problemas da própria MovingPay que travam o suporte (acesso, infraestrutura, ferramenta, outro time).
 * Mostra o que está aberto agora, quanto custou nos últimos 30 dias e o que volta sempre (candidato a resolver de vez).
 */
export function Impedimentos() {
  const [aba, setAba] = useState<'abertos' | 'resolvidos'>('abertos');
  const [novo, setNovo] = useState(false);
  const ind = useIndicadoresImpedimentos();
  const lista = useImpedimentos(aba);
  const recorrencia = useRecorrencia();

  return (
    <>
      <header className="linha entre" style={{ alignItems: 'flex-end' }}>
        <div>
          <span className="suave" style={{ fontSize: 13 }}>
            Suporte
          </span>
          <h1>Impedimentos</h1>
          <p className="suave" style={{ margin: '4px 0 0', maxWidth: 760 }}>
            O que é da MovingPay e impede o suporte de trabalhar: sem acesso ao banco, VPN ou Warpgate fora,
            permissão faltando, ferramenta caída, outro time que não responde. Demanda ligada a um impedimento
            aberto fica como "Bloqueada (interno)" e volta sozinha para a fila quando ele é resolvido.
          </p>
        </div>
        <button type="button" className="botao primario" onClick={() => setNovo(true)}>
          + Novo impedimento
        </button>
      </header>

      <section className="grade" style={{ ['--min' as string]: '170px' }}>
        <div className={`mini-kpi ${ind.data?.abertos ? 'tom-r' : 'tom-g'}`}>
          <span style={{ fontSize: 13 }}>Abertos agora</span>
          <strong>{ind.data?.abertos ?? '–'}</strong>
          {!!ind.data?.escalados && <span style={{ fontSize: 12 }}>{ind.data.escalados} escalado(s)</span>}
        </div>
        <div className={`mini-kpi ${ind.data?.demandas_travadas ? 'tom-a' : 'tom-cinza'}`}>
          <span style={{ fontSize: 13 }}>Demandas travadas</span>
          <strong>{ind.data?.demandas_travadas ?? '–'}</strong>
          {!!ind.data?.empresas_afetadas && (
            <span style={{ fontSize: 12 }}>de {ind.data.empresas_afetadas} empresa(s)</span>
          )}
        </div>
        <div className="mini-kpi tom-cinza">
          <span style={{ fontSize: 13 }}>Tempo parado (30 dias)</span>
          <strong>{ind.data ? horas(ind.data.horas_30d) : '–'}</strong>
        </div>
        <div className="mini-kpi tom-cinza">
          <span style={{ fontSize: 13 }}>Impedimentos (30 dias)</span>
          <strong>{ind.data?.ultimos_30d ?? '–'}</strong>
        </div>
      </section>

      <section className="cartao" style={{ padding: 0 }}>
        <div className="abas" role="tablist" style={{ padding: '0 16px' }}>
          {(['abertos', 'resolvidos'] as const).map((a) => (
            <button key={a} type="button" role="tab" aria-selected={aba === a} onClick={() => setAba(a)}>
              {a === 'abertos' ? 'Abertos' : 'Resolvidos'}
            </button>
          ))}
        </div>
        {lista.isLoading ? (
          <div style={{ padding: 20 }}>
            <Carregando />
          </div>
        ) : lista.error ? (
          <div style={{ padding: 20 }}>
            <Falha erro={lista.error} />
          </div>
        ) : !lista.data?.length ? (
          <div className="logs-vazio">
            <strong>
              {aba === 'abertos' ? 'Nenhum impedimento aberto. 🎉' : 'Nenhum impedimento resolvido ainda.'}
            </strong>
            <span className="suave">
              Use "Estou bloqueado" no detalhe de uma demanda, ou "+ Novo impedimento" aqui.
            </span>
          </div>
        ) : (
          <div className="lista-impedimentos">
            {lista.data.map((i) => (
              <CartaoImpedimento key={i.id} i={i} />
            ))}
          </div>
        )}
      </section>

      <section className="cartao" style={{ padding: 0 }}>
        <div style={{ padding: '18px 24px 8px' }}>
          <h2>O que volta sempre (90 dias)</h2>
          <p className="suave" style={{ margin: '4px 0 0' }}>
            Impedimentos agrupados pelo que estava bloqueado. O que aparece aqui várias vezes pede uma solução
            definitiva, não mais um chamado.
          </p>
        </div>
        {recorrencia.isLoading ? (
          <div style={{ padding: 20 }}>
            <Carregando />
          </div>
        ) : !recorrencia.data?.length ? (
          <p className="suave" style={{ padding: '0 24px 20px' }}>
            Ainda sem histórico.
          </p>
        ) : (
          <div className="rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  <th>O que ficou bloqueado</th>
                  <th>Tipo</th>
                  <th>Vezes</th>
                  <th>Tempo parado</th>
                  <th>Demandas travadas</th>
                  <th>Última vez</th>
                </tr>
              </thead>
              <tbody>
                {recorrencia.data.map((r) => (
                  <tr key={r.recurso}>
                    <td>
                      <strong>{r.recurso}</strong>
                    </td>
                    <td>{ROTULO_TIPO_IMPEDIMENTO[r.tipo] ?? r.tipo}</td>
                    <td>
                      <span
                        className={`etiqueta ${r.vezes >= 3 ? 'tom-r' : r.vezes === 2 ? 'tom-a' : 'tom-cinza'}`}
                      >
                        {r.vezes}×
                      </span>
                    </td>
                    <td>{horas(r.horas)}</td>
                    <td>{r.demandas}</td>
                    <td className="suave">{data(r.ultimo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {novo && <ModalNovoImpedimento aoFechar={() => setNovo(false)} />}
    </>
  );
}

function CartaoImpedimento({ i }: { i: Impedimento }) {
  const atualizar = useAtualizarImpedimento();
  const [resolvendo, setResolvendo] = useState(false);
  const [escalando, setEscalando] = useState(false);
  const resolvido = i.status === 'resolvido';

  return (
    <article className={`cartao-impedimento ${i.status}`}>
      <div className="linha entre" style={{ gap: 8 }}>
        <div className="linha" style={{ gap: 8 }}>
          <span
            className={`etiqueta ${resolvido ? 'tom-g' : i.status === 'escalado' ? 'tom-roxo' : 'tom-r'}`}
          >
            {ROTULO_STATUS_IMPEDIMENTO[i.status]}
          </span>
          <span className="etiqueta tom-cinza">{ROTULO_TIPO_IMPEDIMENTO[i.tipo]}</span>
          <span className="suave">{i.alcance === 'time' ? 'Afeta o time todo' : 'Afeta uma pessoa'}</span>
        </div>
        <span
          className={`idade ${resolvido ? 'ok' : i.horas_parado > 72 ? 'risco' : i.horas_parado > 24 ? 'atencao' : 'ok'}`}
        >
          {resolvido ? 'ficou' : 'parado há'} {horas(i.horas_parado)}
        </span>
      </div>
      <h2>{i.titulo}</h2>
      {i.descricao && <p className="descricao-demanda">{i.descricao}</p>}
      <dl className="metadados metadados-linha">
        <dt>Bloqueado</dt>
        <dd>{i.recurso ?? '—'}</dd>
        <dt>Quem destrava</dt>
        <dd>{i.responsavel ?? '—'}</dd>
        <dt>Reportado por</dt>
        <dd>
          {i.reportado_por ?? '—'} · {data(i.criado_em)}
        </dd>
        {i.resolvido_em && (
          <>
            <dt>Resolvido</dt>
            <dd>
              {data(i.resolvido_em)}
              {i.resolucao ? ` · ${i.resolucao}` : ''}
            </dd>
          </>
        )}
      </dl>
      {!!i.demandas.length && (
        <div className="demandas-travadas">
          <span className="suave">
            {resolvido ? 'Travou' : 'Travando'} {i.demandas.length} demanda{i.demandas.length > 1 ? 's' : ''}:
          </span>
          {i.demandas.map((d) => (
            <Link key={d.id} to={`/suporte/demandas/${d.id}`} className="chip-demanda">
              {d.titulo}
              {d.empresa_nome ? ` · ${d.empresa_nome}` : ''}
              <span className="suave"> ({ROTULO_STATUS[d.status]})</span>
            </Link>
          ))}
        </div>
      )}
      {atualizar.error && <p className="erro">{mensagemErro(atualizar.error)}</p>}
      <div className="linha" style={{ justifyContent: 'flex-end' }}>
        {resolvido ? (
          <button
            type="button"
            className="botao"
            onClick={() => atualizar.mutate({ id: i.id, status: 'aberto' })}
          >
            Reabrir
          </button>
        ) : (
          <>
            {i.status === 'aberto' && (
              <button type="button" className="botao" onClick={() => setEscalando(true)}>
                Escalar
              </button>
            )}
            <button type="button" className="botao primario" onClick={() => setResolvendo(true)}>
              Resolvido
            </button>
          </>
        )}
      </div>
      {resolvendo && (
        <Fechamento
          titulo="Impedimento resolvido"
          rotulo="Como foi resolvido? (opcional)"
          botao="Marcar como resolvido"
          aoFechar={() => setResolvendo(false)}
          aoConfirmar={(t) =>
            atualizar.mutate(
              { id: i.id, status: 'resolvido', resolucao: t || null },
              { onSuccess: () => setResolvendo(false) },
            )
          }
        />
      )}
      {escalando && (
        <Fechamento
          titulo="Escalar impedimento"
          rotulo="Para quem foi escalado?"
          inicial={i.responsavel ?? ''}
          botao="Escalar"
          aoFechar={() => setEscalando(false)}
          aoConfirmar={(t) =>
            atualizar.mutate(
              { id: i.id, status: 'escalado', ...(t ? { responsavel: t } : {}) },
              { onSuccess: () => setEscalando(false) },
            )
          }
        />
      )}
    </article>
  );
}

function Fechamento({
  titulo,
  rotulo,
  botao,
  inicial = '',
  aoFechar,
  aoConfirmar,
}: {
  titulo: string;
  rotulo: string;
  botao: string;
  inicial?: string;
  aoFechar: () => void;
  aoConfirmar: (texto: string) => void;
}) {
  const [texto, setTexto] = useState(inicial);
  return (
    <Modal titulo={titulo} aoFechar={aoFechar} largura={480}>
      <form
        className="form-suporte"
        onSubmit={(e) => {
          e.preventDefault();
          aoConfirmar(texto.trim());
        }}
      >
        <label className="rotulo-campo">
          {rotulo}
          <input className="campo" maxLength={200} value={texto} onChange={(e) => setTexto(e.target.value)} />
        </label>
        <div className="linha" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="botao" onClick={aoFechar}>
            Cancelar
          </button>
          <button type="submit" className="botao primario">
            {botao}
          </button>
        </div>
      </form>
    </Modal>
  );
}
