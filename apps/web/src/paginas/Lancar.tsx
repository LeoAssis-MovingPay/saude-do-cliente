import type { Gravidade } from '@saude/contracts';
import { type ReactNode, createContext, useContext, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  useEmpresasCadastro,
  useExcluirLancamento,
  useLancamentosRecentes,
  useLancar,
  useMotivos,
  useUsuariosCadastro,
} from '../api/consultas';
import { useAdmin, useEu } from '../api/conta';
import type { LancamentoRecente } from '../api/tipos';
import { EscolhaGravidade } from '../componentes/EscolhaGravidade';
import { Modal } from '../componentes/cadastro/Modal';
import { TIPOS_ATRITO, nomeGravidade } from '../componentes/gravidade';
import { nomeMotivo } from '../componentes/motivos';
import { mensagemErro } from './cadastro/comum';

type Aba = 'atrito' | 'interacao' | 'nota' | 'elogio';
const ABAS: { id: Aba; rotulo: string; dica: string }[] = [
  {
    id: 'atrito',
    rotulo: 'Atrito',
    dica: 'Algo que desgastou a relação. Tira pontos e perde peso com o tempo.',
  },
  {
    id: 'interacao',
    rotulo: 'Interação',
    dica: 'Contato que não passou pelo WhatsApp monitorado nem pelo Jira (ligação, e-mail, reunião). Conta como atendimento.',
  },
  { id: 'nota', rotulo: 'Nota', dica: 'Contexto para quem cuida da conta. Não mexe no score.' },
  {
    id: 'elogio',
    rotulo: 'Elogio / feedback',
    dica: 'O cliente elogiou ou deu um retorno. Fica no usuário que fez e conta na empresa dele.',
  },
];

const CANAIS = [
  { valor: 'ligacao', rotulo: 'Ligação' },
  { valor: 'email', rotulo: 'E-mail' },
  { valor: 'reuniao', rotulo: 'Reunião' },
  { valor: 'whatsapp_fora', rotulo: 'WhatsApp (fora do bot)' },
];
const NOME_CANAL: Record<string, string> = {
  ...Object.fromEntries(CANAIS.map((c) => [c.valor, c.rotulo])),
  whatsapp: 'WhatsApp',
  jira: 'Jira',
};

const hoje = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD no fuso local
const agora = () => {
  const d = new Date();
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); // datetime-local
};
/** Meio-dia no fuso local: a data não "volta um dia" ao virar UTC. */
const diaParaIso = (dia: string) => new Date(`${dia}T12:00:00`).toISOString();
const localParaIso = (v: string) => new Date(v).toISOString();

/** Nome de quem lança fica salvo neste navegador para não digitar toda vez. */
function lerPor() {
  try {
    return localStorage.getItem('lancar.por') ?? '';
  } catch {
    return '';
  }
}
function salvarPor(v: string) {
  try {
    localStorage.setItem('lancar.por', v);
  } catch {
    /* sem armazenamento: só não lembra */
  }
}

function Rotulo({
  texto,
  children,
  largura = '1 1 240px',
}: { texto: string; children: ReactNode; largura?: string }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: o campo vem em children, dentro do label
    <label className="rotulo-campo" style={{ flex: largura }}>
      {texto}
      {children}
    </label>
  );
}

/** Antes de gravar, mostra o resumo e pede confirmação. */
type Confirmar = (linhas: string[], gravar: () => void) => void;
const ContextoConfirmar = createContext<Confirmar>((_, gravar) => gravar());

type Feito = { msg: string; tipo: 'atrito' | 'interacao' | 'nota' | 'elogio'; id: string };

export function Lancar() {
  const [params] = useSearchParams();
  const [aba, setAba] = useState<Aba>((params.get('aba') as Aba) || 'atrito');
  const [empresaId, setEmpresaId] = useState(params.get('empresa') ?? '');
  const [usuarioId, setUsuarioId] = useState(params.get('usuario') ?? '');
  const [por, setPor] = useState(lerPor);
  const [ok, setOk] = useState<Feito | null>(null);
  const [desfeito, setDesfeito] = useState(false);
  const [pergunta, setPergunta] = useState<{ linhas: string[]; gravar: () => void } | null>(null);
  const { data: eu } = useEu();
  const admin = useAdmin();
  const excluir = useExcluirLancamento();

  const empresas = useEmpresasCadastro('', false);
  const usuarios = useUsuariosCadastro(empresaId, '');
  const recentes = useLancamentosRecentes(empresaId);

  const comum = () => ({
    empresa_id: empresaId,
    usuario_id: usuarioId || null,
    // com login, quem lançou é a conta; o nome digitado só vale no token de desenvolvimento
    por: eu?.via === 'token' ? por.trim() || undefined : undefined,
  });
  const pronto = (msg: string, tipo: Feito['tipo']) => (id: string) => {
    if (eu?.via === 'token') salvarPor(por.trim());
    setDesfeito(false);
    setOk({ msg, tipo, id });
  };
  const nomeEmpresa = empresas.data?.find((e) => e.id === empresaId)?.nome ?? '—';
  const nomeUsuario = usuarios.data?.find((u) => u.id === usuarioId)?.nome;
  const confirmar: Confirmar = (linhas, gravar) => setPergunta({ linhas, gravar });
  const info = ABAS.find((a) => a.id === aba);

  return (
    <ContextoConfirmar.Provider
      value={(linhas, gravar) =>
        confirmar(
          [
            ...linhas,
            `Empresa: ${nomeEmpresa}`,
            `Usuário: ${nomeUsuario ?? 'empresa toda'}`,
            `Lançado por: ${eu?.via === 'token' ? por.trim() || eu.nome : (eu?.nome ?? '—')}`,
          ],
          gravar,
        )
      }
    >
      {pergunta && (
        <Modal titulo="Confirmar" aoFechar={() => setPergunta(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
              {pergunta.linhas.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <div className="linha">
              <button
                type="button"
                className="botao primario"
                onClick={() => {
                  pergunta.gravar();
                  setPergunta(null);
                }}
              >
                Confirmar
              </button>
              <button type="button" className="botao" onClick={() => setPergunta(null)}>
                Voltar
              </button>
            </div>
          </div>
        </Modal>
      )}
      <header>
        <h1>Lançar manualmente</h1>
        <p className="suave" style={{ maxWidth: 760, margin: '4px 0 0' }}>
          Usa a mesma API que o Grok. O que é lançado aqui entra já aprovado, com origem “manual” e o nome da
          sua conta. Com usuário escolhido, fica nele e conta também na empresa em que ele está.
        </p>
      </header>

      <section className="cartao" style={{ padding: 0 }}>
        <div className="abas" role="tablist" style={{ padding: '0 16px' }}>
          {ABAS.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={aba === a.id}
              onClick={() => {
                setAba(a.id);
                setOk(null);
              }}
            >
              {a.rotulo}
            </button>
          ))}
        </div>

        <div className="lancar-form" style={{ paddingBottom: 0 }}>
          <span className="suave" style={{ fontSize: 13 }}>
            {info?.dica}
          </span>
          <div className="linha" style={{ alignItems: 'flex-end' }}>
            <Rotulo texto="Empresa (subadquirente) *">
              <select
                className="campo"
                required
                value={empresaId}
                onChange={(e) => {
                  setEmpresaId(e.target.value);
                  setUsuarioId('');
                }}
              >
                <option value="">Selecione</option>
                {empresas.data?.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nome}
                  </option>
                ))}
              </select>
            </Rotulo>
            <Rotulo texto={aba === 'elogio' ? 'Quem elogiou / deu o feedback' : 'Usuário'}>
              <select
                className="campo"
                value={usuarioId}
                disabled={!empresaId}
                onChange={(e) => setUsuarioId(e.target.value)}
              >
                <option value="">Empresa toda (sem usuário específico)</option>
                {usuarios.data?.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nome}
                    {u.area ? ` · ${u.area}` : ''}
                  </option>
                ))}
              </select>
            </Rotulo>
            {/* com login, quem lançou é a própria conta; o campo só aparece no token de desenvolvimento */}
            {eu?.via === 'token' && (
              <Rotulo texto="Lançado por" largura="0 1 220px">
                <input
                  className="campo"
                  value={por}
                  placeholder="Seu nome"
                  onChange={(e) => setPor(e.target.value)}
                />
              </Rotulo>
            )}
          </div>
        </div>

        {aba === 'atrito' && (
          <FormAtrito comum={comum} aoSalvar={pronto('Atrito lançado: já conta no score.', 'atrito')} />
        )}
        {aba === 'interacao' && (
          <FormInteracao
            comum={comum}
            aoSalvar={pronto('Interação lançada: entra nas métricas em instantes.', 'interacao')}
          />
        )}
        {aba === 'nota' && <FormNota comum={comum} aoSalvar={pronto('Nota salva.', 'nota')} />}
        {aba === 'elogio' && (
          <FormElogio comum={comum} aoSalvar={(msg) => pronto(msg, 'elogio')} usuarioId={usuarioId} />
        )}

        {ok && (
          <div role="status" className="linha" style={{ margin: '0 24px 20px', gap: 12 }}>
            <span style={{ color: desfeito ? 'var(--texto-3)' : 'var(--verde-texto)', fontWeight: 600 }}>
              {desfeito ? 'Lançamento desfeito.' : ok.msg}
            </span>
            {!desfeito && (
              <button
                type="button"
                className="botao"
                disabled={excluir.isPending}
                onClick={() =>
                  excluir.mutate({ tipo: ok.tipo, id: ok.id }, { onSuccess: () => setDesfeito(true) })
                }
              >
                Desfazer
              </button>
            )}
            {empresaId && !desfeito && <Link to={`/empresas/${empresaId}`}>Ver empresa</Link>}
            {excluir.error && <span className="erro">{mensagemErro(excluir.error)}</span>}
          </div>
        )}
      </section>

      <section className="cartao">
        <h2 style={{ marginTop: 0 }}>
          Últimos lançamentos
          {empresaId && empresas.data
            ? ` · ${empresas.data.find((e) => e.id === empresaId)?.nome ?? ''}`
            : ''}
        </h2>
        {recentes.data?.length === 0 && <p className="suave">Nada lançado à mão ainda.</p>}
        {recentes.data?.map((l) => (
          <ItemLancamento
            key={`${l.tipo}-${l.id}`}
            l={l}
            aoExcluir={
              admin
                ? () =>
                    confirmar(
                      [`Excluir ${NOME_TIPO[l.tipo].toLowerCase()}: ${l.titulo}`, `${l.empresa_nome}`],
                      () => excluir.mutate({ tipo: l.tipo, id: l.id }),
                    )
                : undefined
            }
          />
        ))}
      </section>
    </ContextoConfirmar.Provider>
  );
}

type Comum = () => { empresa_id: string; usuario_id: string | null; por?: string };

function Rodape({ salvando, erro, rotulo }: { salvando: boolean; erro: unknown; rotulo: string }) {
  return (
    <div className="linha">
      <button type="submit" className="botao primario" disabled={salvando}>
        {salvando ? 'Salvando…' : rotulo}
      </button>
      {!!erro && <span className="erro">{mensagemErro(erro)}</span>}
    </div>
  );
}

function FormAtrito({ comum, aoSalvar }: { comum: Comum; aoSalvar: (id: string) => void }) {
  const confirmar = useContext(ContextoConfirmar);
  const vazio = {
    tipo: 'operacional',
    gravidade: 'media' as Gravidade,
    titulo: '',
    descricao: '',
    referencia: '',
    dia: hoje(),
  };
  const [d, setD] = useState(vazio);
  const criar = useLancar('atritos');
  const mudar = (k: keyof typeof d) => (v: string) => setD((s) => ({ ...s, [k]: v }));
  return (
    <form
      className="lancar-form"
      onSubmit={(ev) => {
        ev.preventDefault();
        confirmar(
          [
            `Atrito ${nomeGravidade(d.gravidade).toLowerCase()}: ${d.titulo.trim()}`,
            `Ocorrido em ${new Date(`${d.dia}T12:00:00`).toLocaleDateString('pt-BR')}`,
          ],
          () =>
            criar.mutate(
              {
                ...comum(),
                tipo: d.tipo,
                gravidade: d.gravidade,
                titulo: d.titulo.trim(),
                descricao: d.descricao.trim() || undefined,
                referencia: d.referencia.trim() || undefined,
                ocorrido_em: diaParaIso(d.dia),
              },
              {
                onSuccess: (r) => {
                  setD(vazio);
                  aoSalvar(r.id);
                },
              },
            ),
        );
      }}
    >
      <div className="linha" style={{ alignItems: 'flex-end' }}>
        <Rotulo texto="Tipo de atrito *">
          <select className="campo" value={d.tipo} onChange={(e) => mudar('tipo')(e.target.value)}>
            {TIPOS_ATRITO.map((t) => (
              <option key={t.valor} value={t.valor}>
                {t.rotulo}
              </option>
            ))}
          </select>
        </Rotulo>
        <Rotulo texto="Data do ocorrido *" largura="0 1 200px">
          <input
            className="campo"
            type="date"
            required
            value={d.dia}
            max={hoje()}
            onChange={(e) => mudar('dia')(e.target.value)}
          />
        </Rotulo>
      </div>
      <EscolhaGravidade valor={d.gravidade} aoMudar={(g) => setD((s) => ({ ...s, gravidade: g }))} />
      <Rotulo texto="Título *" largura="1 1 auto">
        <input
          className="campo"
          required
          minLength={3}
          maxLength={140}
          value={d.titulo}
          placeholder="Ex.: Repasse do dia 27 atrasou e cliente escalou"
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
      <Rotulo texto="Referência (opcional)" largura="1 1 auto">
        <input
          className="campo"
          maxLength={200}
          value={d.referencia}
          placeholder="SUP-1234, link da conversa, e-mail…"
          onChange={(e) => mudar('referencia')(e.target.value)}
        />
      </Rotulo>
      <Rodape salvando={criar.isPending} erro={criar.error} rotulo="Lançar atrito" />
    </form>
  );
}

function FormInteracao({ comum, aoSalvar }: { comum: Comum; aoSalvar: (id: string) => void }) {
  const confirmar = useContext(ContextoConfirmar);
  const vazio = { canal: 'ligacao', motivo: '', resumo: '', recebido: agora(), respondido: '' };
  const [d, setD] = useState(vazio);
  const motivos = useMotivos();
  const criar = useLancar('interacoes');
  const mudar = (k: keyof typeof d) => (v: string) => setD((s) => ({ ...s, [k]: v }));
  return (
    <form
      className="lancar-form"
      onSubmit={(ev) => {
        ev.preventDefault();
        confirmar(
          [
            `Interação por ${NOME_CANAL[d.canal] ?? d.canal}: ${nomeMotivo(d.motivo)}`,
            `Recebida em ${new Date(d.recebido).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`,
          ],
          () =>
            criar.mutate(
              {
                ...comum(),
                canal: d.canal,
                motivo: d.motivo,
                resumo: d.resumo.trim() || undefined,
                recebido_em: localParaIso(d.recebido),
                respondido_em: d.respondido ? localParaIso(d.respondido) : undefined,
              },
              {
                onSuccess: (r) => {
                  setD({ ...vazio, recebido: agora() });
                  aoSalvar(r.id);
                },
              },
            ),
        );
      }}
    >
      <div className="linha" style={{ alignItems: 'flex-end' }}>
        <Rotulo texto="Canal *" largura="1 1 200px">
          <select className="campo" value={d.canal} onChange={(e) => mudar('canal')(e.target.value)}>
            {CANAIS.map((c) => (
              <option key={c.valor} value={c.valor}>
                {c.rotulo}
              </option>
            ))}
          </select>
        </Rotulo>
        <Rotulo texto="Motivo *" largura="1 1 240px">
          <select
            className="campo"
            required
            value={d.motivo}
            onChange={(e) => mudar('motivo')(e.target.value)}
          >
            <option value="">Selecione</option>
            {motivos.data?.map((m) => (
              <option key={m.codigo} value={m.codigo} title={m.descricao}>
                {nomeMotivo(m.codigo, m.descricao)}
              </option>
            ))}
          </select>
        </Rotulo>
        <Rotulo texto="Recebido em *" largura="0 1 220px">
          <input
            className="campo"
            type="datetime-local"
            required
            value={d.recebido}
            onChange={(e) => mudar('recebido')(e.target.value)}
          />
        </Rotulo>
        <Rotulo texto="Respondido em" largura="0 1 220px">
          <input
            className="campo"
            type="datetime-local"
            min={d.recebido}
            value={d.respondido}
            onChange={(e) => mudar('respondido')(e.target.value)}
          />
        </Rotulo>
      </div>
      <span className="suave" style={{ fontSize: 13, marginTop: -6 }}>
        Com “respondido em”, o tempo entra na média de 1ª resposta da empresa e do usuário.
      </span>
      <Rotulo texto="Resumo" largura="1 1 auto">
        <textarea
          className="campo"
          maxLength={2000}
          value={d.resumo}
          placeholder="Ex.: Ligou cobrando o repasse; expliquei o atraso do banco."
          onChange={(e) => mudar('resumo')(e.target.value)}
        />
      </Rotulo>
      <Rodape salvando={criar.isPending} erro={criar.error} rotulo="Lançar interação" />
    </form>
  );
}

function FormNota({ comum, aoSalvar }: { comum: Comum; aoSalvar: (id: string) => void }) {
  const confirmar = useContext(ContextoConfirmar);
  const [texto, setTexto] = useState('');
  const criar = useLancar('notas');
  return (
    <form
      className="lancar-form"
      onSubmit={(ev) => {
        ev.preventDefault();
        confirmar([`Nota: ${texto.trim().slice(0, 160)}${texto.trim().length > 160 ? '…' : ''}`], () =>
          criar.mutate(
            { ...comum(), texto: texto.trim() },
            {
              onSuccess: (r) => {
                setTexto('');
                aoSalvar(r.id);
              },
            },
          ),
        );
      }}
    >
      <Rotulo texto="Nota *" largura="1 1 auto">
        <textarea
          className="campo"
          required
          maxLength={4000}
          value={texto}
          placeholder="Ex.: Financeiro deles trocou de gestor; o novo é bem mais exigente com prazo."
          onChange={(e) => setTexto(e.target.value)}
        />
      </Rotulo>
      <Rodape salvando={criar.isPending} erro={criar.error} rotulo="Salvar nota" />
    </form>
  );
}

function FormElogio({
  comum,
  aoSalvar,
  usuarioId,
}: {
  comum: Comum;
  aoSalvar: (msg: string) => (id: string) => void;
  usuarioId: string;
}) {
  const confirmar = useContext(ContextoConfirmar);
  const vazio = { tipo: 'elogio' as 'elogio' | 'feedback', canal: 'whatsapp', texto: '', dia: hoje() };
  const [d, setD] = useState(vazio);
  const criar = useLancar('elogios');
  return (
    <form
      className="lancar-form"
      onSubmit={(ev) => {
        ev.preventDefault();
        const tipo = d.tipo;
        confirmar([`${tipo === 'elogio' ? 'Elogio' : 'Feedback'}: ${d.texto.trim().slice(0, 160)}`], () =>
          criar.mutate(
            { ...comum(), tipo, canal: d.canal, texto: d.texto.trim(), ocorrido_em: diaParaIso(d.dia) },
            {
              onSuccess: (r) => {
                setD(vazio);
                aoSalvar(
                  tipo === 'elogio'
                    ? 'Elogio lançado: soma pontos no usuário e na empresa.'
                    : 'Feedback registrado (não mexe no score).',
                )(r.id);
              },
            },
          ),
        );
      }}
    >
      <fieldset className="escolha-gravidade">
        <legend>O que foi *</legend>
        <div className="linha" style={{ gap: 8 }}>
          {(
            [
              ['elogio', 'Elogio', 'var(--verde-fundo)', 'var(--verde-texto)'],
              ['feedback', 'Feedback / sugestão', 'var(--roxo-fundo)', 'var(--roxo-texto)'],
            ] as const
          ).map(([valor, rotulo, fundo, cor]) => (
            <button
              key={valor}
              type="button"
              aria-pressed={d.tipo === valor}
              onClick={() => setD((s) => ({ ...s, tipo: valor }))}
              style={{
                background: d.tipo === valor ? fundo : 'var(--superficie)',
                color: cor,
                borderColor: d.tipo === valor ? cor : 'var(--borda-forte)',
                fontWeight: d.tipo === valor ? 600 : 400,
              }}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <span className="suave" style={{ fontSize: 13 }}>
          {d.tipo === 'elogio'
            ? 'Elogio devolve 3 pontos por 60 dias (até 6), no usuário e na empresa dele.'
            : 'Feedback fica registrado no usuário e na empresa, sem mexer no score.'}
          {!usuarioId && ' Escolha o usuário que fez, se souber.'}
        </span>
      </fieldset>
      <div className="linha" style={{ alignItems: 'flex-end' }}>
        <Rotulo texto="Canal" largura="1 1 220px">
          <select
            className="campo"
            value={d.canal}
            onChange={(e) => setD((s) => ({ ...s, canal: e.target.value }))}
          >
            <option value="whatsapp">WhatsApp</option>
            {CANAIS.filter((c) => c.valor !== 'whatsapp_fora').map((c) => (
              <option key={c.valor} value={c.valor}>
                {c.rotulo}
              </option>
            ))}
            <option value="jira">Jira</option>
          </select>
        </Rotulo>
        <Rotulo texto="Data *" largura="0 1 200px">
          <input
            className="campo"
            type="date"
            required
            max={hoje()}
            value={d.dia}
            onChange={(e) => setD((s) => ({ ...s, dia: e.target.value }))}
          />
        </Rotulo>
      </div>
      <Rotulo texto="O que o cliente disse *" largura="1 1 auto">
        <textarea
          className="campo"
          required
          minLength={3}
          maxLength={2000}
          value={d.texto}
          placeholder="Ex.: “Atendimento de vocês resolveu em 10 minutos, parabéns ao time.”"
          onChange={(e) => setD((s) => ({ ...s, texto: e.target.value }))}
        />
      </Rotulo>
      <Rodape
        salvando={criar.isPending}
        erro={criar.error}
        rotulo={d.tipo === 'elogio' ? 'Lançar elogio' : 'Lançar feedback'}
      />
    </form>
  );
}

const NOME_TIPO: Record<LancamentoRecente['tipo'], string> = {
  atrito: 'Atrito',
  interacao: 'Interação',
  nota: 'Nota',
  elogio: 'Elogio',
  feedback: 'Feedback',
};

export function ItemLancamento({ l, aoExcluir }: { l: LancamentoRecente; aoExcluir?: () => void }) {
  let titulo = l.titulo;
  let detalhe = l.detalhe;
  if (l.tipo === 'interacao') {
    const [canal, motivo] = l.titulo.split(' · ');
    titulo = `${NOME_CANAL[canal ?? ''] ?? canal} · ${nomeMotivo(motivo ?? null)}`;
  }
  if (l.tipo === 'atrito' && detalhe) {
    const [g, ...resto] = detalhe.split(' · ');
    detalhe = [`Gravidade ${nomeGravidade(g ?? '').toLowerCase()}`, ...resto].join(' · ');
  }
  if ((l.tipo === 'elogio' || l.tipo === 'feedback') && detalhe)
    detalhe = `via ${NOME_CANAL[detalhe] ?? detalhe}`;
  return (
    <div className="lancamento-item">
      <span className={`selo-tipo selo-${l.tipo}`}>{NOME_TIPO[l.tipo]}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <strong style={{ fontWeight: 600 }}>{titulo}</strong>
        {detalhe && <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>{detalhe}</div>}
        <div className="suave" style={{ fontSize: 12 }}>
          <Link to={`/empresas/${l.empresa_id}`}>{l.empresa_nome}</Link>
          {l.usuario_nome && (
            <>
              {' · '}
              <Link to={`/usuarios/${l.usuario_id}`}>{l.usuario_nome}</Link>
            </>
          )}
          {' · '}
          {new Date(l.quando).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
          {l.por ? ` · ${l.por}` : ''}
        </div>
      </div>
      {aoExcluir && (
        <button type="button" className="botao" onClick={aoExcluir} title="Desfazer este lançamento">
          Excluir
        </button>
      )}
    </div>
  );
}
