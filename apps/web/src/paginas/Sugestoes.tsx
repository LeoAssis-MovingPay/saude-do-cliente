import type { Gravidade } from '@saude/contracts';
import { type ReactNode, useEffect, useState } from 'react';
import {
  useContagemSugestoes,
  useDecidirSugestao,
  useEmpresasCadastro,
  useMotivos,
  useSugestoes,
  useUsuariosCadastro,
} from '../api/consultas';
import { useAdmin } from '../api/conta';
import type { StatusSugestao, SugestaoPendente } from '../api/tipos';
import { EscolhaGravidade } from '../componentes/EscolhaGravidade';
import { Carregando, Falha } from '../componentes/Estado';
import { TIPOS_ATRITO, estiloGravidade, nomeGravidade } from '../componentes/gravidade';
import { nomeMotivo } from '../componentes/motivos';
import { mensagemErro } from './cadastro/comum';

const ROTULO = { atrito: 'Atrito', vinculo: 'Vínculo', motivo: 'Motivo', elogio: 'Elogio' } as const;
const FILTROS = ['', 'atrito', 'vinculo', 'motivo', 'elogio'] as const;
const SITUACOES: { valor: StatusSugestao; rotulo: string }[] = [
  { valor: 'pendente', rotulo: 'Pendentes' },
  { valor: 'aprovada', rotulo: 'Aprovadas' },
  { valor: 'rejeitada', rotulo: 'Rejeitadas' },
];

/** ISO → "AAAA-MM-DD" no fuso de Brasília (para o campo de data). */
const diaDe = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
/** "AAAA-MM-DD" → ISO ao meio-dia de Brasília (o dia não vira na conversão). */
const isoDoDia = (dia: string) => `${dia}T12:00:00-03:00`;
const dataCurta = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

interface PayloadAtrito {
  titulo: string;
  gravidade: Gravidade;
  descricao?: string;
  tipo_atrito?: string;
  motivo?: string;
  telefones?: string[];
  evidencia?: { trecho?: string; conversa_id?: string };
  /** Quando o atrito aconteceu (o Grok manda quando sabe). */
  ocorrido_em?: string;
}
interface PayloadElogio {
  subtipo: 'elogio' | 'feedback';
  texto: string;
  telefones?: string[];
  ocorrido_em?: string;
  evidencia?: { trecho?: string };
}
interface PayloadVinculo {
  telefone: string;
  nome_sugerido?: string;
  area_sugerida?: string;
  email?: string;
  grupo_jid?: string;
}
interface PayloadMotivo {
  descricao: string;
  exemplos?: string[];
  motivo_mais_proximo?: string;
}

export function Sugestoes() {
  const [status, setStatus] = useState<StatusSugestao>('pendente');
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number]>('');
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(busca.trim()), 350);
    return () => clearTimeout(t);
  }, [busca]);
  const { data, isLoading, error, isFetching } = useSugestoes({
    status,
    tipo: filtro || undefined,
    busca: buscaAplicada || undefined,
  });
  const contagem = useContagemSugestoes();
  const doStatus = contagem.data?.[status] ?? {};
  const conta = (t: string) =>
    t
      ? (doStatus[t as keyof typeof doStatus] ?? 0)
      : Object.values(doStatus).reduce((a, b) => a + (b ?? 0), 0);
  const totalStatus = (st: StatusSugestao) =>
    Object.values(contagem.data?.[st] ?? {}).reduce((a, b) => a + (b ?? 0), 0);
  const lista = data ?? [];

  return (
    <>
      <header>
        <h1>Sugestões do Grok</h1>
        <p className="suave" style={{ maxWidth: 760, margin: '4px 0 0' }}>
          Tudo o que o Grok envia entra aqui como sugestão. Só depois de aprovado passa a contar na saúde da
          empresa e do usuário. Dá para corrigir qualquer campo antes de aprovar. Aprovadas e rejeitadas ficam
          no histórico.
        </p>
      </header>
      <nav className="abas" role="tablist" aria-label="Situação">
        {SITUACOES.map((st) => (
          <button
            key={st.valor}
            type="button"
            role="tab"
            aria-selected={status === st.valor}
            onClick={() => setStatus(st.valor)}
          >
            {st.rotulo}
            {contagem.data && <span className="suave"> · {totalStatus(st.valor)}</span>}
          </button>
        ))}
      </nav>
      <div className="linha entre">
        <div className="linha" role="group" aria-label="Filtrar por tipo" style={{ gap: 6 }}>
          {FILTROS.map((f) => (
            <button
              key={f}
              type="button"
              className={`pilula ${filtro === f ? 'ativa' : ''}`}
              aria-pressed={filtro === f}
              onClick={() => setFiltro(f)}
            >
              {f ? ROTULO[f] : 'Todas'} · {conta(f)}
            </button>
          ))}
        </div>
        <input
          className="campo"
          type="search"
          aria-label="Pesquisar sugestões"
          placeholder="Empresa, texto ou telefone"
          style={{ width: 'min(300px, 100%)' }}
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      </div>
      {isLoading && <Carregando />}
      {error && <Falha erro={error} />}
      {!isLoading && !error && lista.length === 0 && (
        <p className="suave">
          {status === 'pendente'
            ? 'Nenhuma sugestão pendente.'
            : `Nenhuma sugestão ${status === 'aprovada' ? 'aprovada' : 'rejeitada'}${buscaAplicada || filtro ? ' com esse filtro' : ''}.`}
        </p>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, opacity: isFetching ? 0.75 : 1 }}>
        {lista.map((s) => (
          <CartaoSugestao key={s.id} s={s} />
        ))}
      </div>
      {status !== 'pendente' && lista.length >= 200 && (
        <p className="suave" style={{ fontSize: 12 }}>
          Mostrando as 200 decisões mais recentes. Use a busca ou o filtro de tipo para achar as mais antigas.
        </p>
      )}
    </>
  );
}

function Chip({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <span className="chip-info">
      <span>{rotulo}</span>
      {children}
    </span>
  );
}

function CartaoSugestao({ s }: { s: SugestaoPendente }) {
  const [editando, setEditando] = useState(false);
  const admin = useAdmin();
  const p = s.payload;
  const quando = new Date(s.criada_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const conf = s.confianca != null ? `${Math.round(s.confianca * 100)}%` : '—';

  let titulo = s.id;
  if (s.tipo === 'atrito') titulo = (p as unknown as PayloadAtrito).titulo;
  if (s.tipo === 'vinculo') {
    const v = p as unknown as PayloadVinculo;
    titulo = `Número novo: ${v.telefone}${v.nome_sugerido ? ` (${v.nome_sugerido})` : ''}`;
  }
  if (s.tipo === 'motivo') titulo = `Motivo fora da lista: “${(p as unknown as PayloadMotivo).descricao}”`;
  if (s.tipo === 'elogio')
    titulo =
      (p as unknown as PayloadElogio).subtipo === 'feedback' ? 'Feedback do cliente' : 'Elogio do cliente';
  const pendente = s.status === 'pendente';
  const trecho = (p as { evidencia?: { trecho?: string } }).evidencia?.trecho;

  return (
    <article className={`cartao cartao-sugestao tipo-${s.tipo}`}>
      <div className="linha entre" style={{ alignItems: 'flex-start' }}>
        <div className="linha" style={{ gap: 10, alignItems: 'center', minWidth: 0 }}>
          <span className={`selo-tipo selo-${s.tipo}`}>{ROTULO[s.tipo]}</span>
          <strong style={{ fontSize: 15 }}>{titulo}</strong>
        </div>
        <span className="suave" style={{ fontSize: 12 }}>
          {s.empresa_nome ?? 'empresa não identificada'} · confiança {conf} · {quando}
        </span>
      </div>

      {s.tipo === 'atrito' && <ResumoAtrito p={p as unknown as PayloadAtrito} s={s} />}
      {s.tipo === 'vinculo' && <ResumoVinculo p={p as unknown as PayloadVinculo} />}
      {s.tipo === 'motivo' && <ResumoMotivo p={p as unknown as PayloadMotivo} />}
      {s.tipo === 'elogio' && <ResumoElogio p={p as unknown as PayloadElogio} s={s} />}

      {trecho && <blockquote className="evidencia">{trecho}</blockquote>}

      {!pendente ? (
        <p className={`decisao-sugestao ${s.status}`}>
          {s.status === 'aprovada' ? 'Aprovada' : 'Rejeitada'}
          {s.decidida_por ? ` por ${s.decidida_por}` : ''}
          {s.decidida_em
            ? ` em ${new Date(s.decidida_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`
            : ''}
        </p>
      ) : !admin ? null : s.tipo === 'atrito' ? (
        <AprovarAtrito
          s={s}
          p={p as unknown as PayloadAtrito}
          editando={editando}
          setEditando={setEditando}
        />
      ) : s.tipo === 'vinculo' ? (
        <AprovarVinculo
          s={s}
          p={p as unknown as PayloadVinculo}
          editando={editando}
          setEditando={setEditando}
        />
      ) : s.tipo === 'elogio' ? (
        <AprovarElogio
          s={s}
          p={p as unknown as PayloadElogio}
          editando={editando}
          setEditando={setEditando}
        />
      ) : (
        <AprovarMotivo
          s={s}
          p={p as unknown as PayloadMotivo}
          editando={editando}
          setEditando={setEditando}
        />
      )}
    </article>
  );
}

function ResumoAtrito({ p, s }: { p: PayloadAtrito; s: SugestaoPendente }) {
  const tipo = TIPOS_ATRITO.find((t) => t.valor === p.tipo_atrito)?.rotulo.split(' (')[0];
  return (
    <>
      {p.descricao && <p style={{ margin: 0, color: 'var(--texto-2)' }}>{p.descricao}</p>}
      <div className="linha" style={{ gap: 8 }}>
        <Chip rotulo="Gravidade sugerida">
          <span style={estiloGravidade(p.gravidade)}>{nomeGravidade(p.gravidade)}</span>
        </Chip>
        {tipo && <Chip rotulo="Tipo">{tipo}</Chip>}
        {p.motivo && <Chip rotulo="Motivo">{nomeMotivo(p.motivo)}</Chip>}
        <Chip rotulo="Usuário">{s.usuario_nome ?? p.telefones?.[0] ?? 'empresa toda'}</Chip>
        <Chip rotulo="Aconteceu em">
          {p.ocorrido_em ? dataCurta(p.ocorrido_em) : `${dataCurta(s.criada_em)} (data da sugestão)`}
        </Chip>
      </div>
    </>
  );
}

function ResumoElogio({ p, s }: { p: PayloadElogio; s: SugestaoPendente }) {
  return (
    <>
      <p style={{ margin: 0, color: 'var(--texto-2)' }}>{p.texto}</p>
      <div className="linha" style={{ gap: 8 }}>
        <Chip rotulo="Tipo">
          {p.subtipo === 'feedback' ? 'Feedback (só registra)' : 'Elogio (devolve pontos)'}
        </Chip>
        <Chip rotulo="Usuário">{s.usuario_nome ?? p.telefones?.[0] ?? 'empresa toda'}</Chip>
        <Chip rotulo="Aconteceu em">
          {p.ocorrido_em ? dataCurta(p.ocorrido_em) : `${dataCurta(s.criada_em)} (data da sugestão)`}
        </Chip>
      </div>
    </>
  );
}

function ResumoVinculo({ p }: { p: PayloadVinculo }) {
  return (
    <div className="linha" style={{ gap: 8 }}>
      <Chip rotulo="Telefone">{p.telefone}</Chip>
      {p.nome_sugerido && <Chip rotulo="Nome">{p.nome_sugerido}</Chip>}
      {p.area_sugerida && <Chip rotulo="Área">{p.area_sugerida}</Chip>}
      {p.email && <Chip rotulo="E-mail">{p.email}</Chip>}
    </div>
  );
}

function ResumoMotivo({ p }: { p: PayloadMotivo }) {
  return (
    <>
      {p.motivo_mais_proximo && (
        <div className="linha" style={{ gap: 8 }}>
          <Chip rotulo="Mais próximo da lista">{nomeMotivo(p.motivo_mais_proximo)}</Chip>
        </div>
      )}
      {!!p.exemplos?.length && (
        <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--texto-2)', fontSize: 14 }}>
          {p.exemplos.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </>
  );
}

interface PropsAprovar<P> {
  s: SugestaoPendente;
  p: P;
  editando: boolean;
  setEditando: (v: boolean) => void;
}

function Rotulo({
  texto,
  children,
  largura = '1 1 220px',
}: { texto: string; children: ReactNode; largura?: string }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: o campo vem em children, dentro do label
    <label className="rotulo-campo" style={{ flex: largura }}>
      {texto}
      {children}
    </label>
  );
}

function SelecaoEmpresa({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) {
  const empresas = useEmpresasCadastro('', false);
  return (
    <Rotulo texto="Empresa *">
      <select className="campo" required value={valor} onChange={(e) => aoMudar(e.target.value)}>
        <option value="">Selecione</option>
        {empresas.data?.map((e) => (
          <option key={e.id} value={e.id}>
            {e.nome}
          </option>
        ))}
      </select>
    </Rotulo>
  );
}

function AprovarAtrito({ s, p, editando, setEditando }: PropsAprovar<PayloadAtrito>) {
  const decidir = useDecidirSugestao();
  const motivos = useMotivos();
  const [d, setD] = useState({
    gravidade: p.gravidade,
    titulo: p.titulo,
    descricao: p.descricao ?? p.evidencia?.trecho ?? '',
    tipo_atrito: p.tipo_atrito ?? 'operacional',
    motivo: p.motivo ?? '',
    empresa_id: s.empresa_id ?? '',
    usuario_id: s.usuario_id ?? '',
    dia: diaDe(p.ocorrido_em ?? s.criada_em),
  });
  const diaInicial = diaDe(p.ocorrido_em ?? s.criada_em);
  // só manda a data quando a pessoa mudou: senão vale a que o Grok mandou (com hora) ou a da sugestão
  const ocorrido = d.dia && d.dia !== diaInicial ? { ocorrido_em: isoDoDia(d.dia) } : {};
  const usuarios = useUsuariosCadastro(editando ? d.empresa_id : '', '');
  const mudar = (k: keyof typeof d) => (v: string) => setD((x) => ({ ...x, [k]: v }));
  const aprovar = () =>
    decidir.mutate({
      id: s.id,
      decisao: 'aprovar',
      dados: editando
        ? {
            gravidade: d.gravidade,
            titulo: d.titulo.trim(),
            descricao: d.descricao.trim() || undefined,
            tipo_atrito: d.tipo_atrito,
            motivo: d.motivo || undefined,
            empresa_id: d.empresa_id || undefined,
            usuario_id: d.usuario_id || null,
            ...ocorrido,
          }
        : { gravidade: d.gravidade, empresa_id: d.empresa_id || undefined, ...ocorrido },
    });
  const semEmpresa = !d.empresa_id;

  return (
    <div className="aprovacao">
      <EscolhaGravidade valor={d.gravidade} aoMudar={(g) => setD((x) => ({ ...x, gravidade: g }))} />
      <CampoDia valor={d.dia} aoMudar={mudar('dia')} />
      {(editando || semEmpresa) && (
        <div className="linha" style={{ alignItems: 'flex-end' }}>
          <SelecaoEmpresa
            valor={d.empresa_id}
            aoMudar={(v) => setD((x) => ({ ...x, empresa_id: v, usuario_id: '' }))}
          />
          {editando && (
            <Rotulo texto="Usuário">
              <select
                className="campo"
                value={d.usuario_id}
                onChange={(e) => mudar('usuario_id')(e.target.value)}
              >
                <option value="">Empresa toda</option>
                {usuarios.data?.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nome}
                  </option>
                ))}
              </select>
            </Rotulo>
          )}
        </div>
      )}
      {editando && (
        <>
          <div className="linha" style={{ alignItems: 'flex-end' }}>
            <Rotulo texto="Tipo de atrito">
              <select
                className="campo"
                value={d.tipo_atrito}
                onChange={(e) => mudar('tipo_atrito')(e.target.value)}
              >
                {TIPOS_ATRITO.map((t) => (
                  <option key={t.valor} value={t.valor}>
                    {t.rotulo}
                  </option>
                ))}
              </select>
            </Rotulo>
            <Rotulo texto="Motivo">
              <select className="campo" value={d.motivo} onChange={(e) => mudar('motivo')(e.target.value)}>
                <option value="">Sem motivo</option>
                {motivos.data?.map((m) => (
                  <option key={m.codigo} value={m.codigo}>
                    {nomeMotivo(m.codigo, m.descricao)}
                  </option>
                ))}
              </select>
            </Rotulo>
          </div>
          <Rotulo texto="Título *" largura="1 1 auto">
            <input
              className="campo"
              required
              minLength={3}
              maxLength={140}
              value={d.titulo}
              onChange={(e) => mudar('titulo')(e.target.value)}
            />
          </Rotulo>
          <Rotulo texto="O que aconteceu" largura="1 1 auto">
            <textarea
              className="campo"
              maxLength={2000}
              value={d.descricao}
              onChange={(e) => mudar('descricao')(e.target.value)}
            />
          </Rotulo>
        </>
      )}
      <Botoes
        id={s.id}
        rotulo={`Aprovar atrito (${nomeGravidade(d.gravidade).toLowerCase()})`}
        aprovar={aprovar}
        desabilitado={decidir.isPending || semEmpresa || d.titulo.trim().length < 3}
        editando={editando}
        setEditando={setEditando}
        erro={decidir.error}
      />
    </div>
  );
}

/** Quando aconteceu: um atrito antigo pesa menos (perde peso com o tempo até zerar). */
function CampoDia({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) {
  const hoje = diaDe(new Date().toISOString());
  return (
    <div className="linha">
      <Rotulo texto="Quando aconteceu" largura="0 0 200px">
        <input
          className="campo"
          type="date"
          required
          max={hoje}
          value={valor}
          onChange={(e) => aoMudar(e.target.value)}
        />
      </Rotulo>
    </div>
  );
}

function AprovarElogio({ s, p, editando, setEditando }: PropsAprovar<PayloadElogio>) {
  const decidir = useDecidirSugestao();
  const diaInicial = diaDe(p.ocorrido_em ?? s.criada_em);
  const [d, setD] = useState({
    subtipo: p.subtipo ?? 'elogio',
    texto: p.texto,
    empresa_id: s.empresa_id ?? '',
    usuario_id: s.usuario_id ?? '',
    dia: diaInicial,
  });
  const usuarios = useUsuariosCadastro(editando ? d.empresa_id : '', '');
  const semEmpresa = !d.empresa_id;
  const aprovar = () =>
    decidir.mutate({
      id: s.id,
      decisao: 'aprovar',
      dados: {
        subtipo: d.subtipo,
        empresa_id: d.empresa_id || undefined,
        ...(d.dia && d.dia !== diaInicial ? { ocorrido_em: isoDoDia(d.dia) } : {}),
        ...(editando ? { descricao: d.texto.trim() || undefined, usuario_id: d.usuario_id || null } : {}),
      },
    });

  return (
    <div className="aprovacao">
      <div className="linha" style={{ alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--texto-2)' }}>Contar como</span>
          <div className="segmentado" role="group" aria-label="Contar como">
            {(
              [
                ['elogio', 'Elogio'],
                ['feedback', 'Só feedback'],
              ] as const
            ).map(([v, r]) => (
              <button
                key={v}
                type="button"
                aria-pressed={d.subtipo === v}
                onClick={() => setD((x) => ({ ...x, subtipo: v }))}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <CampoDia valor={d.dia} aoMudar={(v) => setD((x) => ({ ...x, dia: v }))} />
      </div>
      {(editando || semEmpresa) && (
        <div className="linha" style={{ alignItems: 'flex-end' }}>
          <SelecaoEmpresa
            valor={d.empresa_id}
            aoMudar={(v) => setD((x) => ({ ...x, empresa_id: v, usuario_id: '' }))}
          />
          {editando && (
            <Rotulo texto="Usuário">
              <select
                className="campo"
                value={d.usuario_id}
                onChange={(e) => setD((x) => ({ ...x, usuario_id: e.target.value }))}
              >
                <option value="">Empresa toda</option>
                {usuarios.data?.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nome}
                  </option>
                ))}
              </select>
            </Rotulo>
          )}
        </div>
      )}
      {editando && (
        <Rotulo texto="Texto" largura="1 1 auto">
          <textarea
            className="campo"
            maxLength={2000}
            value={d.texto}
            onChange={(e) => setD((x) => ({ ...x, texto: e.target.value }))}
          />
        </Rotulo>
      )}
      <Botoes
        id={s.id}
        rotulo={d.subtipo === 'elogio' ? 'Aprovar elogio' : 'Registrar feedback'}
        aprovar={aprovar}
        desabilitado={decidir.isPending || semEmpresa}
        editando={editando}
        setEditando={setEditando}
        erro={decidir.error}
      />
    </div>
  );
}

function AprovarVinculo({ s, p, editando, setEditando }: PropsAprovar<PayloadVinculo>) {
  const decidir = useDecidirSugestao();
  const [d, setD] = useState({
    empresa_id: s.empresa_id ?? '',
    nome: p.nome_sugerido ?? '',
    area: p.area_sugerida ?? '',
  });
  const faltando = !d.empresa_id || d.nome.trim().length < 2;
  const aberto = editando || faltando;
  return (
    <div className="aprovacao">
      {aberto && (
        <div className="linha" style={{ alignItems: 'flex-end' }}>
          <SelecaoEmpresa valor={d.empresa_id} aoMudar={(v) => setD((x) => ({ ...x, empresa_id: v }))} />
          <Rotulo texto="Nome *">
            <input
              className="campo"
              value={d.nome}
              onChange={(e) => setD((x) => ({ ...x, nome: e.target.value }))}
            />
          </Rotulo>
          <Rotulo texto="Área">
            <input
              className="campo"
              value={d.area}
              onChange={(e) => setD((x) => ({ ...x, area: e.target.value }))}
            />
          </Rotulo>
        </div>
      )}
      <Botoes
        id={s.id}
        rotulo="Criar usuário e vincular"
        aprovar={() =>
          decidir.mutate({
            id: s.id,
            decisao: 'aprovar',
            dados: { empresa_id: d.empresa_id, nome: d.nome.trim(), area: d.area.trim() || undefined },
          })
        }
        desabilitado={decidir.isPending || faltando}
        editando={editando}
        setEditando={setEditando}
        erro={decidir.error}
      />
    </div>
  );
}

const codigoDe = (t: string) =>
  t
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'm_$1')
    .slice(0, 40);

function AprovarMotivo({ s, p, editando, setEditando }: PropsAprovar<PayloadMotivo>) {
  const decidir = useDecidirSugestao();
  const [d, setD] = useState({ codigo: codigoDe(p.descricao), descricao: p.descricao });
  return (
    <div className="aprovacao">
      {editando && (
        <div className="linha" style={{ alignItems: 'flex-end' }}>
          <Rotulo texto="Código *">
            <input
              className="campo"
              value={d.codigo}
              pattern="[a-z][a-z0-9_]{1,39}"
              onChange={(e) => setD((x) => ({ ...x, codigo: e.target.value }))}
            />
          </Rotulo>
          <Rotulo texto="Descrição *" largura="2 1 320px">
            <input
              className="campo"
              value={d.descricao}
              onChange={(e) => setD((x) => ({ ...x, descricao: e.target.value }))}
            />
          </Rotulo>
        </div>
      )}
      <Botoes
        id={s.id}
        rotulo="Criar motivo novo"
        aprovar={() =>
          decidir.mutate({
            id: s.id,
            decisao: 'aprovar',
            dados: { codigo: d.codigo, descricao: d.descricao },
          })
        }
        desabilitado={decidir.isPending || !/^[a-z][a-z0-9_]{1,39}$/.test(d.codigo)}
        editando={editando}
        setEditando={setEditando}
        erro={decidir.error}
      />
    </div>
  );
}

function Botoes({
  id,
  rotulo,
  aprovar,
  desabilitado,
  editando,
  setEditando,
  erro,
}: {
  id: string;
  rotulo: string;
  aprovar: () => void;
  desabilitado: boolean;
  editando: boolean;
  setEditando: (v: boolean) => void;
  erro: unknown;
}) {
  const rejeitar = useDecidirSugestao();
  return (
    <div className="linha">
      <button type="button" className="botao primario" disabled={desabilitado} onClick={aprovar}>
        {rotulo}
      </button>
      <button type="button" className="botao" onClick={() => setEditando(!editando)}>
        {editando ? 'Fechar edição' : 'Editar antes'}
      </button>
      <button
        type="button"
        className="botao perigo"
        style={{ marginLeft: 'auto' }}
        disabled={rejeitar.isPending}
        onClick={() => rejeitar.mutate({ id, decisao: 'rejeitar' })}
      >
        Rejeitar
      </button>
      {!!(erro || rejeitar.error) && <span className="erro">{mensagemErro(erro || rejeitar.error)}</span>}
    </div>
  );
}
