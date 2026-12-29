import { type FormEvent, type ReactNode, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ErroApi } from '../../api/cliente';
import { useEmpresasCadastro } from '../../api/consultas';
import { useEu } from '../../api/conta';
import {
  type DadosDemanda,
  type DemandaResumo,
  type OrigemDemanda,
  type PrioridadeDemanda,
  ROTULO_ORIGEM,
  ROTULO_PRIORIDADE,
  ROTULO_TIPO_IMPEDIMENTO,
  type TipoImpedimento,
  idade,
  linkJira,
  tomIdade,
  useAtualizarDemanda,
  useCriarDemanda,
  useCriarImpedimento,
  useEquipe,
  useManterDemanda,
  useResumoSuporte,
} from '../../api/suporte';
import { Avatar } from '../Avatar';
import { BadgeFaixa } from '../Faixa';
import { Icone } from '../Icone';
import { Modal } from '../cadastro/Modal';

/** Texto do erro da API para mostrar no formulário. */
export function mensagemErro(e: unknown): string {
  if (e instanceof ErroApi) {
    const corpo = e.corpo as { erro?: string; detalhes?: { campo: string; mensagem: string }[] } | null;
    if (corpo?.detalhes?.length) return corpo.detalhes.map((d) => `${d.campo}: ${d.mensagem}`).join(' · ');
    if (corpo?.erro === 'sem_permissao') return 'Sua conta não pode alterar o Suporte.';
    if (corpo?.erro) return corpo.erro.replace(/_/g, ' ');
    return `Erro ${e.status} ao falar com a API.`;
  }
  return 'Não foi possível salvar.';
}

/** Rótulo ligado ao campo (o campo recebe o id). */
export function Campo({ rotulo, render }: { rotulo: string; render: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="rotulo-campo">
      <label htmlFor={id}>{rotulo}</label>
      {render(id)}
    </div>
  );
}

export function SeletorEmpresa({
  valor,
  aoMudar,
  id,
}: { valor: string; aoMudar: (v: string) => void; id?: string }) {
  const { data } = useEmpresasCadastro('', false);
  return (
    <select id={id} className="campo" value={valor} onChange={(e) => aoMudar(e.target.value)}>
      <option value="">Sem empresa</option>
      {data?.map((e) => (
        <option key={e.id} value={e.id}>
          {e.nome}
        </option>
      ))}
    </select>
  );
}

export function SeletorDono({
  valor,
  aoMudar,
  id,
}: { valor: string; aoMudar: (v: string) => void; id?: string }) {
  const { data } = useEquipe();
  return (
    <select id={id} className="campo" value={valor} onChange={(e) => aoMudar(e.target.value)}>
      <option value="">Sem dono</option>
      {data?.map((c) => (
        <option key={c.id} value={c.id}>
          {c.nome}
        </option>
      ))}
    </select>
  );
}

export function SeletorPrioridade({
  valor,
  aoMudar,
  id,
}: { valor: PrioridadeDemanda; aoMudar: (v: PrioridadeDemanda) => void; id?: string }) {
  return (
    <select
      id={id}
      className="campo"
      value={valor}
      onChange={(e) => aoMudar(e.target.value as PrioridadeDemanda)}
    >
      {(Object.keys(ROTULO_PRIORIDADE) as PrioridadeDemanda[]).map((p) => (
        <option key={p} value={p}>
          {ROTULO_PRIORIDADE[p]}
        </option>
      ))}
    </select>
  );
}

const TOM_FASE = { dev: 'tom-b', validacao: 'tom-roxo', concluida: 'tom-g', encerrada: 'tom-cinza' } as const;

/** Chave da DSMM com o status do Jira ao lado. `comLink` só fora de outro link (o card já é um). */
export function SeloDsmm({
  d,
  comLink,
}: { d: Pick<DemandaResumo, 'dsmm_chave' | 'dsmm_status' | 'dsmm_fase'>; comLink?: boolean }) {
  if (!d.dsmm_chave) return null;
  const texto = `${d.dsmm_chave}${d.dsmm_status ? ` · ${d.dsmm_status}` : ''}`;
  const classe = `etiqueta ${TOM_FASE[d.dsmm_fase ?? 'dev']}`;
  return comLink ? (
    <a className={classe} href={linkJira(d.dsmm_chave)} target="_blank" rel="noreferrer">
      {texto} ↗
    </a>
  ) : (
    <span className={classe}>{texto}</span>
  );
}

/** Em http o navegador não libera a área de transferência moderna: usa o jeito antigo. */
export async function copiar(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // sem permissão: tenta o jeito antigo
  }
  const t = document.createElement('textarea');
  t.value = texto;
  t.style.position = 'fixed';
  t.style.opacity = '0';
  document.body.append(t);
  t.select();
  const ok = document.execCommand('copy');
  t.remove();
  return ok;
}

/** Abrir a conversa original e copiar o link dela, num botão só. */
export function BotaoConversa({ link, rotulo = 'Abrir conversa' }: { link: string; rotulo?: string }) {
  const [estado, setEstado] = useState<'' | 'ok' | 'falhou'>('');
  useEffect(() => {
    if (!estado) return;
    const t = setTimeout(() => setEstado(''), 2000);
    return () => clearTimeout(t);
  }, [estado]);
  const dica = estado === 'ok' ? 'Copiado' : estado === 'falhou' ? 'Não copiou' : 'Copiar link';
  return (
    <span className="botao-conversa">
      <a className="botao botao-pequeno" href={link} target="_blank" rel="noreferrer">
        <Icone nome="externo" tamanho={14} />
        {rotulo}
      </a>
      <button
        type="button"
        className={`botao botao-pequeno ${estado}`}
        title="Copiar link da conversa"
        onClick={async () => setEstado((await copiar(link)) ? 'ok' : 'falhou')}
      >
        <Icone nome={estado === 'ok' ? 'check' : 'copiar'} tamanho={14} />
        <span aria-live="polite">{dica}</span>
      </button>
    </span>
  );
}

/** Só aparece quando a saúde do cliente pede atenção. */
export function SaudeRuim({ faixa }: { faixa: string | null }) {
  if (faixa !== 'risco' && faixa !== 'atencao') return null;
  return <BadgeFaixa faixa={faixa} />;
}

export function SeloOrigem({ origem }: { origem: OrigemDemanda }) {
  return <span className={`selo-origem ${origem}`}>{ROTULO_ORIGEM[origem]}</span>;
}

export function SeloPrioridade({ prioridade }: { prioridade: PrioridadeDemanda }) {
  if (prioridade === 'media' || prioridade === 'baixa') return null;
  return (
    <span className={`etiqueta ${prioridade === 'critica' ? 'tom-r' : 'tom-a'}`}>
      {ROTULO_PRIORIDADE[prioridade]}
    </span>
  );
}

/** Idade colorida: verde até 1 dia, amarelo até 3, vermelho depois. */
export function Idade({ desde, rotulo }: { desde: string; rotulo?: string }) {
  return (
    <span
      className={`idade ${tomIdade(desde)}`}
      title={`${rotulo ?? 'Desde'} ${new Date(desde).toLocaleString('pt-BR')}`}
    >
      <Icone nome="relogio" tamanho={13} />
      {idade(desde)}
    </span>
  );
}

/** Primeiro e último nome: no time há mais de um Gustavo. */
const nomeCurto = (nome: string) => {
  const p = nome.trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p.at(-1)}` : nome;
};

/** Foto e nome de quem é dono. O meu fica destacado, para achar de longe no quadro. */
export function Dono({ id, nome, foto }: { id: string | null; nome: string; foto: string | null }) {
  const eu = useEu();
  const meu = !!id && eu.data?.id === id;
  return (
    <span className={`dono-card ${meu ? 'meu' : ''}`} title={meu ? `${nome} (você)` : `Dono: ${nome}`}>
      <span>{nomeCurto(nome)}</span>
      <Avatar nome={nome} foto={foto} tamanho={24} />
    </span>
  );
}

/** A rotina acha que acabou, mas quem fecha é uma pessoa: concluir ou dizer que ainda não. */
export function PareceResolvida({
  id,
  motivo,
  children,
}: { id: string; motivo: string; children?: ReactNode }) {
  const atualizar = useAtualizarDemanda();
  const manter = useManterDemanda();
  const ocupado = atualizar.isPending || manter.isPending;
  const erro = atualizar.error ?? manter.error;
  return (
    <div className="parece-resolvida">
      <div>
        <strong>Parece resolvida.</strong> {motivo}
        {children}
        {erro && <p className="erro">{mensagemErro(erro)}</p>}
      </div>
      <div className="linha" style={{ gap: 8 }}>
        <button
          type="button"
          className="botao botao-pequeno"
          disabled={ocupado}
          onClick={() => manter.mutate(id)}
        >
          Ainda não
        </button>
        <button
          type="button"
          className="botao botao-pequeno primario"
          disabled={ocupado}
          onClick={() => atualizar.mutate({ id, status: 'concluida' })}
        >
          Concluir
        </button>
      </div>
    </div>
  );
}

/** Card da demanda na Fila (arrastável entre colunas). */
export function CartaoDemanda({ d, arrastavel }: { d: DemandaResumo; arrastavel: boolean }) {
  const fechada = d.status === 'concluida' || d.status === 'descartada';
  return (
    <Link
      to={`/suporte/demandas/${d.id}`}
      className={`cartao-demanda ${d.bloqueada && !fechada ? 'bloqueada' : ''} prioridade-${d.prioridade}`}
      draggable={arrastavel}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/demanda', d.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
    >
      <div className="linha entre" style={{ gap: 6 }}>
        <SeloOrigem origem={d.origem} />
        <div className="linha" style={{ gap: 6 }}>
          <SeloPrioridade prioridade={d.prioridade} />
          {!fechada && <Idade desde={d.criado_em} rotulo="Aberta em" />}
        </div>
      </div>
      <strong className="cartao-demanda-titulo">{d.titulo}</strong>
      <div className="linha entre" style={{ gap: 6, flexWrap: 'nowrap' }}>
        <span className="suave cartao-demanda-empresa">
          {d.empresa_nome ?? d.solicitante ?? 'Sem empresa'}
        </span>
        {!fechada && <SaudeRuim faixa={d.empresa_faixa} />}
      </div>
      {(d.dsmm_chave || (d.problema_id && !fechada)) && (
        <div className="linha" style={{ gap: 6 }}>
          <SeloDsmm d={d} />
          {d.problema_id && !fechada && <span className="etiqueta tom-a">Em massa</span>}
        </div>
      )}
      {d.encerrar_motivo && !fechada && (
        <span className="etiqueta tom-g" title={d.encerrar_motivo}>
          Parece resolvida
        </span>
      )}
      <div className="linha entre" style={{ gap: 6 }}>
        <span className="suave" style={{ fontSize: 12 }}>
          {d.ticket_chave ?? ''}
          {d.bloqueada && !fechada && <span className="etiqueta tom-r">🚧 Bloqueada</span>}
        </span>
        {d.dono_nome ? (
          <Dono id={d.dono_id} nome={d.dono_nome} foto={d.dono_foto} />
        ) : (
          <span className="suave" style={{ fontSize: 12 }}>
            sem dono
          </span>
        )}
      </div>
    </Link>
  );
}

/** Faixa no topo das telas do Suporte enquanto houver impedimento interno aberto. */
export function AvisoImpedimentos() {
  const { data } = useResumoSuporte();
  if (!data?.impedimentos_abertos) return null;
  const n = data.impedimentos_abertos;
  return (
    <Link to="/suporte/impedimentos" className="aviso-impedimentos">
      <Icone nome="impedimento" />
      <span>
        <strong>
          {n} impedimento{n > 1 ? 's' : ''} interno{n > 1 ? 's' : ''} aberto{n > 1 ? 's' : ''}
        </strong>
        {data.bloqueadas
          ? ` travando ${data.bloqueadas} demanda${data.bloqueadas > 1 ? 's' : ''}`
          : ' (nenhuma demanda ligada ainda)'}
      </span>
      <span style={{ marginLeft: 'auto' }}>Ver →</span>
    </Link>
  );
}

/** `inicial` = rascunho de outra tela (URs, por exemplo). O contexto dele vai junto e aparece para conferir. */
export function ModalNovaDemanda({
  aoFechar,
  aoCriar,
  inicial,
}: {
  aoFechar: () => void;
  aoCriar?: (id: string) => void;
  inicial?: DadosDemanda & { titulo: string };
}) {
  const criar = useCriarDemanda();
  const [titulo, setTitulo] = useState(inicial?.titulo ?? '');
  const [descricao, setDescricao] = useState(inicial?.descricao ?? '');
  const [empresa, setEmpresa] = useState(inicial?.empresa_id ?? '');
  const c = inicial?.contexto;
  const levaJunto = [
    ['Próximo passo', c?.proximo_passo],
    ['Evidências', c?.evidencias],
    ['Como listar as URs', c?.como_replicar],
  ].filter((x): x is [string, string] => !!x[1]);
  const [dono, setDono] = useState('');
  const [prioridade, setPrioridade] = useState<PrioridadeDemanda>(inicial?.prioridade ?? 'media');
  const [solicitante, setSolicitante] = useState('');
  const [ticket, setTicket] = useState('');
  const [link, setLink] = useState('');

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    criar.mutate(
      {
        titulo: titulo.trim(),
        descricao: descricao.trim() || null,
        empresa_id: empresa || null,
        dono_id: dono || null,
        prioridade,
        solicitante: solicitante.trim() || null,
        ticket_chave: ticket.trim() || null,
        origem_link: link.trim() || null,
        assunto: inicial?.assunto ?? null,
        assunto_rotulo: inicial?.assunto_rotulo ?? null,
        contexto: c ?? null,
      },
      {
        onSuccess: (d) => {
          aoFechar();
          aoCriar?.(d.id);
        },
      },
    );
  };

  return (
    <Modal titulo="Nova demanda" aoFechar={aoFechar} largura={640}>
      <form onSubmit={enviar} className="form-suporte">
        <label className="rotulo-campo">
          O que precisa ser feito
          <input
            className="campo"
            required
            maxLength={200}
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
          />
        </label>
        <label className="rotulo-campo">
          Detalhes
          <textarea
            className="campo area"
            rows={c ? 11 : 4}
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
          />
        </label>
        {!!levaJunto.length && (
          <details className="leva-junto">
            <summary>
              Também vai na demanda:{' '}
              {levaJunto.map(([r]) => r.charAt(0).toLowerCase() + r.slice(1)).join(', ')}
            </summary>
            {levaJunto.map(([rotulo, texto]) => (
              <div key={rotulo}>
                <strong>{rotulo}</strong>
                <pre>{texto}</pre>
              </div>
            ))}
          </details>
        )}
        <div className="grade" style={{ ['--min' as string]: '200px' }}>
          <Campo
            rotulo="Empresa"
            render={(id) => <SeletorEmpresa id={id} valor={empresa} aoMudar={setEmpresa} />}
          />
          <Campo rotulo="Dono" render={(id) => <SeletorDono id={id} valor={dono} aoMudar={setDono} />} />
          <Campo
            rotulo="Prioridade"
            render={(id) => <SeletorPrioridade id={id} valor={prioridade} aoMudar={setPrioridade} />}
          />
          <label className="rotulo-campo">
            Quem pediu
            <input
              className="campo"
              placeholder="Cliente, comercial, financeiro…"
              value={solicitante}
              onChange={(e) => setSolicitante(e.target.value)}
            />
          </label>
          <label className="rotulo-campo">
            Ticket (SUP ou DSMM)
            <input
              className="campo"
              placeholder="SUP-1234"
              value={ticket}
              onChange={(e) => setTicket(e.target.value)}
            />
          </label>
          <label className="rotulo-campo">
            Link da conversa
            <input
              className="campo"
              type="url"
              placeholder="https://… (Slack, Chatwoot)"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
          </label>
        </div>
        {criar.error && <p className="erro">{mensagemErro(criar.error)}</p>}
        <div className="linha" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="botao" onClick={aoFechar}>
            Cancelar
          </button>
          <button type="submit" className="botao primario" disabled={criar.isPending || !titulo.trim()}>
            {criar.isPending ? 'Criando…' : 'Criar demanda'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Registrar impedimento. Vindo do detalhe da demanda ("Estou bloqueado"), já liga a demanda. */
export function ModalNovoImpedimento({ aoFechar, demandaId }: { aoFechar: () => void; demandaId?: string }) {
  const criar = useCriarImpedimento();
  const [titulo, setTitulo] = useState('');
  const [tipo, setTipo] = useState<TipoImpedimento>('acesso');
  const [recurso, setRecurso] = useState('');
  const [alcance, setAlcance] = useState<'pessoa' | 'time'>('time');
  const [responsavel, setResponsavel] = useState('');
  const [descricao, setDescricao] = useState('');

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    criar.mutate(
      {
        titulo: titulo.trim(),
        tipo,
        recurso: recurso.trim() || null,
        alcance,
        responsavel: responsavel.trim() || null,
        descricao: descricao.trim() || null,
        demanda_ids: demandaId ? [demandaId] : [],
      },
      { onSuccess: aoFechar },
    );
  };

  return (
    <Modal titulo={demandaId ? 'Estou bloqueado' : 'Novo impedimento'} aoFechar={aoFechar} largura={600}>
      <p className="suave" style={{ margin: 0 }}>
        Problema da própria MovingPay que impede o suporte de trabalhar: sem acesso ao banco, VPN fora,
        permissão faltando, ferramenta caída, outro time que não responde.
      </p>
      <form onSubmit={enviar} className="form-suporte">
        <label className="rotulo-campo">
          O que está acontecendo
          <input
            className="campo"
            required
            maxLength={200}
            placeholder="Sem acesso ao banco de produção pelo Warpgate"
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
          />
        </label>
        <div className="grade" style={{ ['--min' as string]: '200px' }}>
          <label className="rotulo-campo">
            Tipo
            <select
              className="campo"
              value={tipo}
              onChange={(e) => setTipo(e.target.value as TipoImpedimento)}
            >
              {(Object.keys(ROTULO_TIPO_IMPEDIMENTO) as TipoImpedimento[]).map((t) => (
                <option key={t} value={t}>
                  {ROTULO_TIPO_IMPEDIMENTO[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="rotulo-campo">
            O que está bloqueado
            <input
              className="campo"
              placeholder="Banco MySQL, Warpgate, Jira…"
              value={recurso}
              onChange={(e) => setRecurso(e.target.value)}
            />
          </label>
          <label className="rotulo-campo">
            Quem é afetado
            <select
              className="campo"
              value={alcance}
              onChange={(e) => setAlcance(e.target.value as 'pessoa' | 'time')}
            >
              <option value="time">O time todo</option>
              <option value="pessoa">Só eu / uma pessoa</option>
            </select>
          </label>
          <label className="rotulo-campo">
            Quem destrava
            <input
              className="campo"
              placeholder="Infra, Dev, TI, gestor…"
              value={responsavel}
              onChange={(e) => setResponsavel(e.target.value)}
            />
          </label>
        </div>
        <label className="rotulo-campo">
          Detalhes
          <textarea
            className="campo area"
            rows={3}
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
          />
        </label>
        {criar.error && <p className="erro">{mensagemErro(criar.error)}</p>}
        <div className="linha" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="botao" onClick={aoFechar}>
            Cancelar
          </button>
          <button type="submit" className="botao primario" disabled={criar.isPending || !titulo.trim()}>
            {criar.isPending ? 'Registrando…' : 'Registrar impedimento'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
