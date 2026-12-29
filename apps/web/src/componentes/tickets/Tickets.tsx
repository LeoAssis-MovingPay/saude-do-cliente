import { urlJira } from '@saude/contracts';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useEmpresasCadastro, useTicket, useTickets } from '../../api/consultas';
import type { DetalheTicket, TicketLista, TicketVinculado } from '../../api/tipos';
import { Carregando, Falha } from '../Estado';
import { Icone } from '../Icone';
import { Modal } from '../cadastro/Modal';

export const NOME_NATUREZA = { suporte: 'Suporte', bug: 'Bug', pedido: 'Pedido', outro: 'Interno' } as const;
const COR_NATUREZA = { suporte: 'tom-b', bug: 'tom-r', pedido: 'tom-g', outro: 'tom-cinza' } as const;
const NOME_PRIORIDADE = { critica: 'Altíssima', alta: 'Alta', media: 'Média', baixa: 'Baixa' } as const;
const COR_PRIORIDADE = { critica: 'tom-r', alta: 'tom-a', media: 'tom-cinza', baixa: 'tom-cinza' } as const;
const NOME_STATUS: Record<string, string> = {
  aberto: 'Em andamento',
  aguardando_cliente: 'Aguardando cliente',
  resolvido: 'Resolvido',
  cancelado: 'Cancelado',
};
const aberto = (s: string) => s === 'aberto' || s === 'aguardando_cliente';

function dias(desde: string, ate?: string | null) {
  return Math.max(0, Math.floor(((ate ? +new Date(ate) : Date.now()) - +new Date(desde)) / 86_400_000));
}
function duracao(de: string, ate: string | null) {
  if (!ate) return '—';
  const min = Math.round((+new Date(ate) - +new Date(de)) / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h}h${String(min % 60).padStart(2, '0')}` : `${Math.floor(h / 24)} dias`;
}

/** Chave do ticket com a cor da área e o link para o Jira. */
export function ChaveJira({ chave, area, base }: { chave: string; area: string; base: string }) {
  return (
    <a
      href={urlJira(base, chave)}
      target="_blank"
      rel="noreferrer"
      className={`etiqueta ${area === 'dev' ? 'tom-roxo' : 'tom-b'}`}
      style={{ fontSize: 12, textDecoration: 'none', whiteSpace: 'nowrap', display: 'inline-flex', gap: 4 }}
      title="Abrir no Jira"
    >
      {chave} ↗
    </a>
  );
}

function ChipVinculo({ v, aoAbrir }: { v: TicketVinculado; aoAbrir: (c: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => aoAbrir(v.chave)}
      title={`${v.resumo ?? v.chave} · ${NOME_STATUS[v.status] ?? v.status}`}
      className={`etiqueta ${v.area === 'dev' ? 'tom-roxo' : 'tom-b'}`}
      style={{
        border: 0,
        cursor: 'pointer',
        font: 'inherit',
        fontSize: 11,
        fontWeight: 600,
        opacity: aberto(v.status) ? 1 : 0.55,
        textDecoration: aberto(v.status) ? 'none' : 'line-through',
      }}
    >
      {v.chave}
      {v.natureza === 'bug' ? ' · bug' : v.natureza === 'pedido' ? ' · pedido' : ''}
    </button>
  );
}

interface Props {
  /** Fixa a empresa (aba Tickets da empresa). */
  empresaId?: string;
}

/** Lista de SUP e DSMM com filtros, vínculos e link para o Jira. Usada na tela Tickets e na empresa. */
export function ListaTickets({ empresaId }: Props) {
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  const [area, setArea] = useState('');
  const [natureza, setNatureza] = useState('');
  const [situacao, setSituacao] = useState('abertos');
  const [prioridade, setPrioridade] = useState('');
  const [empresa, setEmpresa] = useState('');
  const [vinculados, setVinculados] = useState(false);
  const [ordem, setOrdem] = useState('recentes');
  const [pagina, setPagina] = useState(1);
  // ?ticket=SUP-123 abre o ticket direto (link da saúde do Jira, na tela Logs)
  const [params] = useSearchParams();
  const [aberta, setAberta] = useState<string | null>(params.get('ticket'));

  useEffect(() => {
    const t = setTimeout(() => {
      setBuscaAplicada(busca);
      setPagina(1);
    }, 350);
    return () => clearTimeout(t);
  }, [busca]);

  const empresas = useEmpresasCadastro('', false);
  const { data, isLoading, error, isFetching } = useTickets({
    busca: buscaAplicada,
    area,
    natureza,
    situacao,
    prioridade,
    empresa_id: empresaId ?? empresa,
    vinculados,
    ordem,
    pagina,
  });
  const mudar =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPagina(1);
    };
  const conta = (a: string, n?: string) =>
    (data?.resumo ?? [])
      .filter((r) => r.area === a && (!n || r.natureza === n))
      .reduce((s, r) => s + r.abertos, 0);
  const paginas = data ? Math.max(1, Math.ceil(data.total / data.limite)) : 1;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {data && (
        <section className="grade" style={{ ['--min' as string]: '170px' }}>
          {[
            { rotulo: 'SUP em aberto', n: conta('suporte'), tom: 'tom-b', a: 'suporte', nat: '' },
            { rotulo: 'Bugs DSMM em aberto', n: conta('dev', 'bug'), tom: 'tom-r', a: 'dev', nat: 'bug' },
            {
              rotulo: 'Pedidos em aberto',
              n: conta('dev', 'pedido') + conta('suporte', 'pedido'),
              tom: 'tom-g',
              a: '',
              nat: 'pedido',
            },
            { rotulo: 'DSMM internos', n: conta('dev', 'outro'), tom: 'tom-cinza', a: 'dev', nat: 'outro' },
          ].map((k) => (
            <button
              key={k.rotulo}
              type="button"
              className="cartao kpi"
              style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit' }}
              onClick={() => {
                setArea(k.a);
                setNatureza(k.nat);
                setSituacao('abertos');
                setPagina(1);
              }}
            >
              <span className="rotulo">{k.rotulo}</span>
              <span className="linha" style={{ gap: 8 }}>
                <span className="valor">{k.n}</span>
                <span className={`etiqueta ${k.tom}`}>filtrar</span>
              </span>
            </button>
          ))}
        </section>
      )}

      <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="linha">
          <input
            className="campo"
            style={{ flex: '1 1 260px' }}
            type="search"
            aria-label="Pesquisar ticket"
            placeholder="Chave (SUP-123, DSMM-45) ou resumo"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <div className="segmentado" role="group" aria-label="Área">
            {[
              ['', 'Todos'],
              ['suporte', 'SUP'],
              ['dev', 'DSMM'],
            ].map(([v, r]) => (
              <button
                key={v}
                type="button"
                aria-pressed={area === v}
                onClick={() => mudar(setArea)(v as string)}
              >
                {r}
              </button>
            ))}
          </div>
          <div className="segmentado" role="group" aria-label="Situação">
            {[
              ['abertos', 'Abertos'],
              ['resolvidos', 'Resolvidos'],
              ['todos', 'Todos'],
            ].map(([v, r]) => (
              <button
                key={v}
                type="button"
                aria-pressed={situacao === v}
                onClick={() => mudar(setSituacao)(v as string)}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <div className="linha">
          <select
            className="campo"
            aria-label="Natureza"
            value={natureza}
            onChange={(e) => mudar(setNatureza)(e.target.value)}
          >
            <option value="">Suporte, bug, pedido e interno</option>
            {Object.entries(NOME_NATUREZA).map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </select>
          <select
            className="campo"
            aria-label="Prioridade"
            value={prioridade}
            onChange={(e) => mudar(setPrioridade)(e.target.value)}
          >
            <option value="">Todas as prioridades</option>
            {Object.entries(NOME_PRIORIDADE).map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </select>
          {!empresaId && (
            <select
              className="campo"
              aria-label="Empresa"
              value={empresa}
              onChange={(e) => mudar(setEmpresa)(e.target.value)}
              style={{ maxWidth: 260 }}
            >
              <option value="">Todas as empresas</option>
              {empresas.data?.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
          )}
          <select
            className="campo"
            aria-label="Ordenar"
            value={ordem}
            onChange={(e) => mudar(setOrdem)(e.target.value)}
          >
            <option value="recentes">Mais recentes</option>
            <option value="antigos">Mais antigos</option>
            <option value="prioridade">Maior prioridade</option>
            <option value="impacto">Mais empresas afetadas</option>
          </select>
          <label className="linha" style={{ gap: 6, fontSize: 14 }}>
            <input
              type="checkbox"
              checked={vinculados}
              onChange={(e) => mudar(setVinculados)(e.target.checked)}
            />
            Só com vínculo
          </label>
        </div>
      </section>

      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}
      {data && data.itens.length === 0 && (
        <section className="cartao">
          <p className="suave" style={{ margin: 0 }}>
            Nenhum ticket com esses filtros. Os tickets chegam pelo Grok (Jira → painel).
          </p>
        </section>
      )}
      {data && data.itens.length > 0 && (
        <section className="cartao" style={{ padding: 0, opacity: isFetching ? 0.7 : 1 }}>
          <div className="rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Tipo</th>
                  <th>Situação</th>
                  <th>Tempo</th>
                  <th>{empresaId ? 'Também afeta' : 'Empresas'}</th>
                  <th>Vínculos</th>
                </tr>
              </thead>
              <tbody>
                {data.itens.map((t) => (
                  <LinhaTicket
                    key={t.chave}
                    t={t}
                    base={data.jira_url}
                    empresaId={empresaId}
                    aoAbrir={setAberta}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="linha entre" style={{ padding: '12px 16px' }}>
            <span className="suave">
              Página {pagina} de {paginas} · {data.total.toLocaleString('pt-BR')} ticket(s)
            </span>
            <div className="linha">
              <button
                type="button"
                className="botao"
                disabled={pagina <= 1}
                onClick={() => setPagina((n) => n - 1)}
              >
                Anterior
              </button>
              <button
                type="button"
                className="botao"
                disabled={pagina >= paginas}
                onClick={() => setPagina((n) => n + 1)}
              >
                Próxima
              </button>
            </div>
          </div>
        </section>
      )}
      {aberta && <DetalheModal chave={aberta} aoFechar={() => setAberta(null)} aoAbrir={setAberta} />}
    </div>
  );
}

function LinhaTicket({
  t,
  base,
  empresaId,
  aoAbrir,
}: { t: TicketLista; base: string; empresaId?: string; aoAbrir: (c: string) => void }) {
  const empresas = empresaId ? t.empresas.filter((e) => e.id !== empresaId) : t.empresas;
  const idade = dias(t.criado_em, aberto(t.status) ? null : t.resolvido_em);
  return (
    <tr>
      <td style={{ minWidth: 260 }}>
        <div className="linha" style={{ gap: 8 }}>
          <ChaveJira chave={t.chave} area={t.area} base={base} />
          <button
            type="button"
            className="botao"
            style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
            onClick={() => aoAbrir(t.chave)}
          >
            Detalhes
          </button>
        </div>
        <div style={{ marginTop: 6, fontWeight: 500 }}>{t.resumo ?? '—'}</div>
      </td>
      <td>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
          <span className={`etiqueta ${COR_NATUREZA[t.natureza]}`}>{NOME_NATUREZA[t.natureza]}</span>
          <span className={`etiqueta ${COR_PRIORIDADE[t.prioridade]}`}>{NOME_PRIORIDADE[t.prioridade]}</span>
          {t.tipo && (
            <span className="suave" style={{ fontSize: 12 }}>
              {t.tipo}
            </span>
          )}
        </div>
      </td>
      <td style={{ whiteSpace: 'nowrap' }}>
        <strong style={{ color: aberto(t.status) ? 'var(--texto)' : 'var(--texto-3)' }}>
          {NOME_STATUS[t.status]}
        </strong>
        <div className="suave" style={{ fontSize: 12 }}>
          {t.status_jira ?? ''}
          {t.resolucao ? ` · ${t.resolucao}` : ''}
        </div>
      </td>
      <td style={{ whiteSpace: 'nowrap', fontSize: 13 }}>
        <div>
          {aberto(t.status) ? 'aberto há ' : 'levou '}
          <strong>{idade} dia(s)</strong>
        </div>
        {t.area === 'suporte' && (
          <div className="suave">1ª resp.: {duracao(t.criado_em, t.primeira_resposta_em)}</div>
        )}
        {t.reaberturas > 0 && (
          <div style={{ color: 'var(--risco)', fontSize: 12 }}>{t.reaberturas}× reaberto</div>
        )}
      </td>
      <td style={{ minWidth: 160 }}>
        {empresas.length === 0 ? (
          <span className="suave">{t.area === 'dev' && !empresaId ? 'nenhuma (interno)' : '—'}</span>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {empresas.slice(0, 3).map((e) => (
              <Link
                key={e.id}
                to={`/empresas/${e.id}`}
                style={{ fontSize: 13, color: 'inherit' }}
                title={
                  e.via === 'vinculo' ? 'Afetada pelo vínculo com um SUP dela' : 'Solicitante da empresa'
                }
              >
                {e.nome}
                {e.via === 'vinculo' && <span className="suave"> · via vínculo</span>}
              </Link>
            ))}
            {empresas.length > 3 && <span className="suave">+{empresas.length - 3}</span>}
          </div>
        )}
      </td>
      <td style={{ minWidth: 140 }}>
        <div className="linha" style={{ gap: 4 }}>
          {t.vinculos.length === 0 && <span className="suave">—</span>}
          {t.vinculos.map((v) => (
            <ChipVinculo key={v.chave} v={v} aoAbrir={aoAbrir} />
          ))}
        </div>
      </td>
    </tr>
  );
}

/** Ticket com a árvore de vínculos (até 2 saltos), por camada. */
function DetalheModal({
  chave,
  aoFechar,
  aoAbrir,
}: { chave: string; aoFechar: () => void; aoAbrir: (c: string) => void }) {
  const { data, isLoading, error } = useTicket(chave);
  return (
    <Modal titulo={chave} aoFechar={aoFechar} largura={980}>
      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}
      {data && <Arvore d={data} aoAbrir={aoAbrir} />}
    </Modal>
  );
}

function Arvore({ d, aoAbrir }: { d: DetalheTicket; aoAbrir: (c: string) => void }) {
  const t = d.ticket;
  // camadas pela distância até o ticket aberto
  const vizinhos = new Map<string, { chave: string; tipo: string | null }[]>();
  for (const a of d.arestas) {
    vizinhos.set(a.de, [...(vizinhos.get(a.de) ?? []), { chave: a.para, tipo: a.tipo }]);
    vizinhos.set(a.para, [...(vizinhos.get(a.para) ?? []), { chave: a.de, tipo: a.tipo }]);
  }
  const nivel = new Map<string, number>([[t.chave, 0]]);
  const via = new Map<string, { de: string; tipo: string | null }>();
  const fila = [t.chave];
  while (fila.length) {
    const atual = fila.shift() as string;
    for (const v of vizinhos.get(atual) ?? [])
      if (!nivel.has(v.chave)) {
        nivel.set(v.chave, (nivel.get(atual) ?? 0) + 1);
        via.set(v.chave, { de: atual, tipo: v.tipo });
        fila.push(v.chave);
      }
  }
  const porChave = new Map(d.nos.map((n) => [n.chave, n]));
  const camadas = (['este', 'ligados', 'segundo'] as const).map((nome, n) => ({
    nome,
    lista: [...nivel.entries()].filter(([, l]) => l === n).map(([c]) => c),
  }));
  const empresasGrafo = new Map<string, string>();
  for (const n of d.nos) if (!n.desconhecido) for (const e of n.empresas) empresasGrafo.set(e.id, e.nome);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="linha" style={{ gap: 8 }}>
        <ChaveJira chave={t.chave} area={t.area} base={d.jira_url} />
        <span className={`etiqueta ${COR_NATUREZA[t.natureza]}`}>{NOME_NATUREZA[t.natureza]}</span>
        <span className={`etiqueta ${COR_PRIORIDADE[t.prioridade]}`}>{NOME_PRIORIDADE[t.prioridade]}</span>
        <strong>{NOME_STATUS[t.status]}</strong>
        {t.tipo && <span className="suave">{t.tipo}</span>}
      </div>
      <p style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>{t.resumo}</p>
      <div className="linha suave" style={{ gap: 16, fontSize: 13 }}>
        <span>Aberto em {new Date(t.criado_em).toLocaleDateString('pt-BR')}</span>
        {t.area === 'suporte' && <span>1ª resposta: {duracao(t.criado_em, t.primeira_resposta_em)}</span>}
        {t.resolvido_em && <span>Resolvido em {new Date(t.resolvido_em).toLocaleDateString('pt-BR')}</span>}
      </div>

      <div>
        <h2 style={{ fontSize: 14, marginBottom: 8 }}>Vínculos</h2>
        {d.arestas.length === 0 ? (
          <p className="suave" style={{ margin: 0 }}>
            Sem vínculos no Jira.
          </p>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 12,
              alignItems: 'start',
            }}
          >
            {camadas.map(({ nome, lista }) => (
              <div key={nome} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span
                  className="suave"
                  style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em' }}
                >
                  {nome === 'este' ? 'Este ticket' : nome === 'ligados' ? 'Ligados a ele' : 'Ligados a esses'}
                </span>
                {lista.map((c) => {
                  const n = porChave.get(c);
                  const v = via.get(c);
                  const dev = n && !n.desconhecido ? n.area === 'dev' : c.startsWith('DSM');
                  return (
                    <div
                      key={c}
                      style={{
                        border: `1px solid ${dev ? 'var(--roxo-borda)' : 'var(--azul-borda)'}`,
                        background: dev ? 'var(--roxo-suave)' : 'var(--azul-suave)',
                        borderRadius: 10,
                        padding: '8px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      {v && (
                        <span className="suave" style={{ fontSize: 11 }}>
                          ↳ ligado a {v.de}
                          {v.tipo ? ` · ${v.tipo}` : ''}
                        </span>
                      )}
                      <span className="linha" style={{ gap: 6 }}>
                        <ChaveJira chave={c} area={dev ? 'dev' : 'suporte'} base={d.jira_url} />
                        {c !== t.chave && n && !n.desconhecido && (
                          <button
                            type="button"
                            onClick={() => aoAbrir(c)}
                            style={{
                              border: 0,
                              background: 'none',
                              color: 'var(--primaria)',
                              cursor: 'pointer',
                              fontSize: 12,
                              padding: 0,
                            }}
                          >
                            abrir aqui
                          </button>
                        )}
                      </span>
                      {n && !n.desconhecido ? (
                        <>
                          <span style={{ fontSize: 12, fontWeight: 500 }}>{n.resumo}</span>
                          <span style={{ fontSize: 11 }}>
                            <span className={`etiqueta ${COR_NATUREZA[n.natureza]}`}>
                              {NOME_NATUREZA[n.natureza]}
                            </span>{' '}
                            <span className="suave">{NOME_STATUS[n.status] ?? n.status}</span>
                          </span>
                        </>
                      ) : (
                        <span className="suave" style={{ fontSize: 12 }}>
                          Ainda não chegou ao painel.
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <h2 style={{ fontSize: 14, marginBottom: 8 }}>Empresas afetadas</h2>
        {t.empresas.length === 0 ? (
          <p className="suave" style={{ margin: 0 }}>
            Nenhuma:{' '}
            {t.area === 'dev'
              ? 'DSMM interno ou sem SUP de cliente ligado.'
              : 'o solicitante não bate com nenhuma empresa (veja a Entrada de clientes).'}
          </p>
        ) : (
          <div className="linha" style={{ gap: 6 }}>
            {t.empresas.map((e) => (
              <Link
                key={e.id}
                to={`/empresas/${e.id}`}
                className="etiqueta tom-cinza"
                style={{ textDecoration: 'none', fontSize: 12 }}
              >
                {e.nome} {e.via === 'vinculo' ? '· via vínculo' : ''}
              </Link>
            ))}
          </div>
        )}
        {empresasGrafo.size > t.empresas.length && (
          <p className="suave" style={{ margin: '8px 0 0', fontSize: 12 }}>
            Na cadeia inteira: {[...empresasGrafo.values()].join(', ')}.
          </p>
        )}
      </div>
      <a
        href={urlJira(d.jira_url, t.chave)}
        target="_blank"
        rel="noreferrer"
        className="botao primario"
        style={{
          alignSelf: 'flex-start',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          textDecoration: 'none',
        }}
      >
        <Icone nome="ticket" tamanho={16} />
        Abrir {t.chave} no Jira
      </a>
    </div>
  );
}
