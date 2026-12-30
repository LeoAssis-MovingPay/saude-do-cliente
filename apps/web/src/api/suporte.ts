import type { RegrasSuporte } from '@saude/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './cliente';

export type StatusDemanda =
  | 'triagem'
  | 'sem_dono'
  | 'em_andamento'
  | 'aguardando_cliente'
  | 'aguardando_dev'
  | 'concluida'
  | 'descartada';
export type PrioridadeDemanda = 'critica' | 'alta' | 'media' | 'baixa';
export type OrigemDemanda = 'manual' | 'slack' | 'whatsapp' | 'jira';

export const ROTULO_STATUS: Record<StatusDemanda, string> = {
  triagem: 'Triagem',
  sem_dono: 'Sem dono',
  em_andamento: 'Em andamento',
  aguardando_cliente: 'Aguardando cliente',
  aguardando_dev: 'Aguardando dev',
  concluida: 'Concluída',
  descartada: 'Descartada',
};
export const ROTULO_PRIORIDADE: Record<PrioridadeDemanda, string> = {
  critica: 'Crítica',
  alta: 'Alta',
  media: 'Média',
  baixa: 'Baixa',
};
export const ROTULO_ORIGEM: Record<OrigemDemanda, string> = {
  manual: 'Painel',
  slack: 'Slack',
  whatsapp: 'WhatsApp',
  jira: 'Jira',
};

export type FaseDsmm = 'dev' | 'validacao' | 'concluida' | 'encerrada';
export type FaixaEmpresa = 'risco' | 'atencao' | 'saudavel' | 'sem_dados';

export interface DemandaResumo {
  id: string;
  titulo: string;
  assunto: string | null;
  assunto_rotulo: string | null;
  problema_id: string | null;
  dsmm_chave: string | null;
  dsmm_status: string | null;
  dsmm_fase: FaseDsmm | null;
  empresa_faixa: FaixaEmpresa | null;
  /** Resumo da conversa escrito pelo Grok. */
  resumo?: string | null;
  proximo_passo?: string | null;
  origem: OrigemDemanda;
  origem_link: string | null;
  status: StatusDemanda;
  prioridade: PrioridadeDemanda;
  empresa_id: string | null;
  empresa_nome: string | null;
  solicitante: string | null;
  dono_id: string | null;
  dono_nome: string | null;
  dono_foto: string | null;
  ticket_chave: string | null;
  prazo_em: string | null;
  criado_em: string;
  status_desde: string;
  concluida_em: string | null;
  bloqueada: boolean;
  /** A rotina de encerramento acha que já está resolvida: a frase do porquê. */
  encerrar_motivo?: string | null;
}

export interface EventoDemanda {
  id: string;
  tipo: 'criada' | 'status' | 'dono' | 'comentario' | 'campo' | 'impedimento' | 'dsmm' | 'massa' | 'cliente';
  texto: string;
  autor: string | null;
  criado_em: string;
}

export interface ContextoDemanda {
  resumo: string | null;
  proximo_passo?: string | null;
  problema: string | null;
  como_replicar: string | null;
  evidencias: string | null;
  observacoes: string | null;
  tipo_sugerido: 'bug' | 'melhoria' | null;
  trechos: { quando: string; autor: string | null; lado: 'cliente' | 'suporte'; texto: string }[];
}

export interface DemandaDetalhe extends DemandaResumo {
  contexto: ContextoDemanda | null;
  conversa_ref: string | null;
  encerrar: {
    motivo: string;
    em: string;
    trechos: { quando: string; autor: string | null; lado: 'cliente' | 'suporte'; texto: string }[];
  } | null;
  /** Preenchido enquanto o Grok não devolve o contexto. */
  contexto_pedido_em: string | null;
  descricao: string | null;
  origem_ref: string | null;
  criado_por: string | null;
  atualizado_em: string;
  empresa_score: number | null;
  eventos: EventoDemanda[];
  impedimentos: {
    id: string;
    titulo: string;
    tipo: TipoImpedimento;
    recurso: string | null;
    status: StatusImpedimento;
    criado_em: string;
    resolvido_em: string | null;
  }[];
}

export type TipoImpedimento =
  | 'acesso'
  | 'infraestrutura'
  | 'ferramenta'
  | 'dependencia'
  | 'processo'
  | 'outro';
export type StatusImpedimento = 'aberto' | 'escalado' | 'resolvido';
export const ROTULO_TIPO_IMPEDIMENTO: Record<TipoImpedimento, string> = {
  acesso: 'Acesso',
  infraestrutura: 'Infraestrutura',
  ferramenta: 'Ferramenta',
  dependencia: 'Dependência de time',
  processo: 'Processo',
  outro: 'Outro',
};
export const ROTULO_STATUS_IMPEDIMENTO: Record<StatusImpedimento, string> = {
  aberto: 'Aberto',
  escalado: 'Escalado',
  resolvido: 'Resolvido',
};

export interface Impedimento {
  id: string;
  titulo: string;
  descricao: string | null;
  tipo: TipoImpedimento;
  recurso: string | null;
  alcance: 'pessoa' | 'time';
  responsavel: string | null;
  status: StatusImpedimento;
  reportado_por: string | null;
  origem: 'manual' | 'slack';
  origem_link: string | null;
  resolucao: string | null;
  criado_em: string;
  escalado_em: string | null;
  resolvido_em: string | null;
  horas_parado: number;
  demandas: { id: string; titulo: string; status: StatusDemanda; empresa_nome: string | null }[];
}

export interface IndicadoresImpedimentos {
  abertos: number;
  escalados: number;
  ultimos_30d: number;
  horas_30d: number;
  demandas_travadas: number;
  empresas_afetadas: number;
}
export interface Recorrencia {
  recurso: string;
  tipo: TipoImpedimento;
  vezes: number;
  horas: number;
  demandas: number;
  ultimo: string;
}

export interface ResumoSuporte {
  triagem: number;
  sem_dono: number;
  minhas: number;
  bloqueadas: number;
  impedimentos_abertos: number;
  massa_abertos: number;
  sem_resposta: number;
  avisos: number;
}
export interface MembroEquipe {
  id: string;
  nome: string;
  foto: string | null;
}

export const useResumoSuporte = () =>
  useQuery({
    queryKey: ['suporte', 'resumo'],
    queryFn: () => api<ResumoSuporte>('/suporte/resumo'),
    refetchInterval: 60_000,
  });

export const useEquipe = () =>
  useQuery({
    queryKey: ['suporte', 'equipe'],
    queryFn: () => api<MembroEquipe[]>('/suporte/equipe'),
    staleTime: 5 * 60_000,
  });

export interface FiltroDemandas {
  status?: StatusDemanda[];
  dono?: string;
  q?: string;
}

export const useDemandas = (f: FiltroDemandas) =>
  useQuery({
    queryKey: ['suporte', 'demandas', f],
    queryFn: () => {
      const p = new URLSearchParams();
      if (f.status?.length) p.set('status', f.status.join(','));
      if (f.dono) p.set('dono', f.dono);
      if (f.q) p.set('q', f.q);
      return api<DemandaResumo[]>(`/suporte/demandas?${p}`);
    },
    placeholderData: (a) => a,
    refetchInterval: 30_000,
  });

export const useDemanda = (id: string) =>
  useQuery({
    queryKey: ['suporte', 'demanda', id],
    queryFn: () => api<DemandaDetalhe>(`/suporte/demandas/${encodeURIComponent(id)}`),
    refetchInterval: (q) => (q.state.data?.contexto_pedido_em ? 20_000 : false),
  });

/** Toda escrita do Suporte relê tudo do Suporte (fila, contadores, detalhe, impedimentos). */
function useEscritaSuporte<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['suporte'] }),
  });
}

export interface DadosDemanda {
  titulo?: string;
  descricao?: string | null;
  status?: StatusDemanda;
  prioridade?: PrioridadeDemanda;
  empresa_id?: string | null;
  dono_id?: string | null;
  ticket_chave?: string | null;
  dsmm_chave?: string | null;
  assunto?: string | null;
  assunto_rotulo?: string | null;
  contexto?: ContextoDemanda | null;
  prazo_em?: string | null;
  solicitante?: string | null;
  origem_link?: string | null;
}

export const useCriarDemanda = () =>
  useEscritaSuporte((d: DadosDemanda & { titulo: string }) =>
    api<DemandaResumo>('/suporte/demandas', { method: 'POST', body: JSON.stringify(d) }),
  );

export const useAtualizarDemanda = () =>
  useEscritaSuporte(({ id, ...d }: DadosDemanda & { id: string }) =>
    api<DemandaResumo>(`/suporte/demandas/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(d),
    }),
  );

export const useComentar = () =>
  useEscritaSuporte(({ id, texto }: { id: string; texto: string }) =>
    api(`/suporte/demandas/${encodeURIComponent(id)}/comentarios`, {
      method: 'POST',
      body: JSON.stringify({ texto }),
    }),
  );

export const useImpedimentos = (status: 'abertos' | 'resolvidos' | 'todos') =>
  useQuery({
    queryKey: ['suporte', 'impedimentos', status],
    queryFn: () => api<Impedimento[]>(`/suporte/impedimentos?status=${status}`),
    refetchInterval: 60_000,
  });

export const useIndicadoresImpedimentos = () =>
  useQuery({
    queryKey: ['suporte', 'impedimentos', 'indicadores'],
    queryFn: () => api<IndicadoresImpedimentos>('/suporte/impedimentos/indicadores'),
    refetchInterval: 60_000,
  });

export const useRecorrencia = () =>
  useQuery({
    queryKey: ['suporte', 'impedimentos', 'recorrencia'],
    queryFn: () => api<Recorrencia[]>('/suporte/impedimentos/recorrencia'),
  });

export interface DadosImpedimento {
  titulo: string;
  descricao?: string | null;
  tipo: TipoImpedimento;
  recurso?: string | null;
  alcance: 'pessoa' | 'time';
  responsavel?: string | null;
  demanda_ids?: string[];
}

export const useCriarImpedimento = () =>
  useEscritaSuporte((d: DadosImpedimento) =>
    api<Impedimento>('/suporte/impedimentos', { method: 'POST', body: JSON.stringify(d) }),
  );

export const useAtualizarImpedimento = () =>
  useEscritaSuporte(
    ({
      id,
      ...d
    }: { id: string; status?: StatusImpedimento; resolucao?: string | null; responsavel?: string | null }) =>
      api(`/suporte/impedimentos/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(d) }),
  );

export const useVincularImpedimento = () =>
  useEscritaSuporte(({ id, demanda_id }: { id: string; demanda_id: string }) =>
    api(`/suporte/impedimentos/${encodeURIComponent(id)}/demandas`, {
      method: 'POST',
      body: JSON.stringify({ demanda_id }),
    }),
  );

export const useDesvincularImpedimento = () =>
  useEscritaSuporte(({ id, demanda_id }: { id: string; demanda_id: string }) =>
    api(`/suporte/impedimentos/${encodeURIComponent(id)}/demandas/${encodeURIComponent(demanda_id)}`, {
      method: 'DELETE',
    }),
  );

export const usePedirContexto = () =>
  useEscritaSuporte((id: string) =>
    api(`/suporte/demandas/${encodeURIComponent(id)}/contexto/pedir`, { method: 'POST', body: '{}' }),
  );

// ---------- DSMM ----------

export interface NovaDsmm {
  tipo: 'bug' | 'melhoria';
  prioridade: PrioridadeDemanda;
  titulo: string;
  contexto: string;
  problema: string;
  como_replicar: string;
  evidencias: string;
  observacoes: string;
}
export interface PreparoDsmm {
  jira_configurado: boolean;
  rascunho: NovaDsmm;
  parecidas: { chave: string; resumo: string; status_jira: string | null; status: string }[];
  tickets: {
    chave: string;
    resumo: string | null;
    area: 'suporte' | 'dev';
    status_jira: string | null;
    prioridade: PrioridadeDemanda;
  }[];
}

/** A DSMM nasce de uma demanda ou de um problema em massa (uma só para todos os clientes). */
export interface AlvoDsmm {
  tipo: 'demandas' | 'massa';
  id: string;
}
export const usePreparoDsmm = ({ tipo, id }: AlvoDsmm) =>
  useQuery({
    queryKey: ['suporte', 'dsmm', tipo, id],
    queryFn: () => api<PreparoDsmm>(`/suporte/${tipo}/${encodeURIComponent(id)}/dsmm`),
  });

export const useAbrirDsmm = () =>
  useEscritaSuporte(({ alvo, ...d }: NovaDsmm & { alvo: AlvoDsmm }) =>
    api<{ chave: string }>(`/suporte/${alvo.tipo}/${encodeURIComponent(alvo.id)}/dsmm`, {
      method: 'POST',
      body: JSON.stringify(d),
    }),
  );

const JIRA = 'https://movingpay.atlassian.net';
export const linkJira = (chave: string) => `${JIRA}/browse/${encodeURIComponent(chave)}`;

// ---------- sem resposta ----------

export interface ConversaSemResposta {
  conversa_ref: string;
  nome: string | null;
  empresa_id: string | null;
  empresa_nome: string | null;
  empresa_faixa: FaixaEmpresa | null;
  link: string | null;
  esperando_desde: string;
  autor: string | null;
  trecho: string | null;
  demanda_id: string | null;
}
export interface ConversaEncerrada {
  conversa_ref: string;
  nome: string | null;
  empresa_nome: string | null;
  link: string | null;
  autor: string | null;
  trecho: string | null;
  encerrada_em: string;
  encerrada_motivo: 'respondida' | 'agradecimento' | 'antiga' | 'apagada';
  encerrada_texto: string | null;
}
export const useSemResposta = () =>
  useQuery({
    queryKey: ['suporte', 'sem-resposta'],
    queryFn: () =>
      api<{
        atualizado_em: string | null;
        rotina_parada: boolean;
        rotina_pausada: boolean;
        conversas: ConversaSemResposta[];
        encerradas: ConversaEncerrada[];
      }>('/suporte/sem-resposta'),
    refetchInterval: 60_000,
  });
export const useDispensarConversa = () =>
  useEscritaSuporte((ref: string) =>
    api(`/suporte/sem-resposta/${encodeURIComponent(ref)}/dispensar`, { method: 'POST', body: '{}' }),
  );
export const useReabrirConversa = () =>
  useEscritaSuporte((ref: string) =>
    api(`/suporte/sem-resposta/${encodeURIComponent(ref)}/reabrir`, { method: 'POST', body: '{}' }),
  );
export const useManterDemanda = () =>
  useEscritaSuporte((id: string) =>
    api(`/suporte/demandas/${encodeURIComponent(id)}/manter`, { method: 'POST', body: '{}' }),
  );
export const useConversaViraDemanda = () =>
  useEscritaSuporte((ref: string) =>
    api<{ id: string }>(`/suporte/sem-resposta/${encodeURIComponent(ref)}/demanda`, {
      method: 'POST',
      body: '{}',
    }),
  );

// ---------- regras ----------

export interface TelaRegras {
  regras: RegrasSuporte;
  atualizado_por: string | null;
  atualizado_em: string | null;
  equipe: { telefone: string; nome: string | null; origem: string }[];
  candidatos: { telefone: string; nome: string | null; grupos: number; exemplos: string[] }[];
  ultima_rodada: string | null;
  rodada_pedida: boolean;
  ultima_revisao: string | null;
  revisao_pedida: boolean;
}
export const useRegras = () =>
  useQuery({
    queryKey: ['suporte', 'regras'],
    queryFn: () => api<TelaRegras>('/suporte/regras'),
    refetchInterval: 30_000,
  });
export const useSalvarRegras = () =>
  useEscritaSuporte((r: RegrasSuporte) => api('/suporte/regras', { method: 'PUT', body: JSON.stringify(r) }));
const usePostRegras = <V>(caminho: string) =>
  useEscritaSuporte((v: V) =>
    api(`/suporte/regras/${caminho}`, { method: 'POST', body: JSON.stringify(v ?? {}) }),
  );
export const useRodarAgora = () => usePostRegras<void>('rodar');
export const useEncerrarAgora = () => usePostRegras<void>('encerrar');
export const useIncluirNaEquipe = () => usePostRegras<{ telefone: string; nome: string }>('equipe');
export const useTirarDaEquipe = () => usePostRegras<{ telefone: string }>('equipe/tirar');
export const useDescartarCandidato = () => usePostRegras<{ telefone: string }>('equipe/descartar');

// ---------- problema em massa ----------

export interface ProblemaMassa {
  id: string;
  assunto: string;
  rotulo: string;
  nivel: 'possivel' | 'massa';
  status: 'aberto' | 'arquivado' | 'descartado';
  dsmm_chave: string | null;
  criado_em: string;
  /** Quando e quem arquivou ou descartou. */
  resolvido_em: string | null;
  resolvido_por: string | null;
  dono_id: string | null;
  dono_nome: string | null;
  observacao: string | null;
  voltas: number;
  voltou_em: string | null;
  /** Mesma causa de outro problema: o assunto deste conta lá. */
  vinculado_a: string | null;
  /** Do mesmo assunto, chegaram depois de arquivar e ainda não passaram do limite. */
  depois: { demandas: number; empresas: number } | null;
  demandas: {
    id: string;
    titulo: string;
    status: StatusDemanda;
    empresa_id: string | null;
    empresa_nome: string | null;
    dono_nome: string | null;
    prioridade: PrioridadeDemanda;
    resumo: string | null;
    criado_em: string;
  }[];
}
export const useMassa = () =>
  useQuery({
    queryKey: ['suporte', 'massa'],
    queryFn: () => api<ProblemaMassa[]>('/suporte/massa'),
    refetchInterval: 60_000,
  });
export const useAtualizarMassa = () =>
  useEscritaSuporte(
    ({
      id,
      ...m
    }: {
      id: string;
      status?: ProblemaMassa['status'];
      observacao?: string | null;
      concluir_demandas?: boolean;
      dono_id?: string;
      dsmm_chave?: string | null;
      vinculado_a?: string | null;
    }) => api(`/suporte/massa/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(m) }),
  );

// ---------- meu dia ----------

export interface MeuDiaExtra {
  conclui_hoje: number;
  conclui_semana: number;
  time_hoje: number;
  novas_hoje: number;
  mudou: (EventoDemanda & { demanda_id: string; titulo: string })[];
  time: {
    id: string;
    nome: string;
    foto: string | null;
    em_andamento: number;
    aguardando: number;
    vencidas: number;
  }[];
  clientes: {
    id: string;
    nome: string;
    score: number | null;
    faixa: FaixaEmpresa;
    demandas: number;
    minhas: number;
    sem_resposta: number;
  }[];
}
export const useMeuDia = () =>
  useQuery({
    queryKey: ['suporte', 'meu-dia'],
    queryFn: () => api<MeuDiaExtra>('/suporte/meu-dia'),
    refetchInterval: 60_000,
  });

// ---------- avisos ----------

export interface Aviso {
  id: number;
  tipo: 'dsmm_concluida' | 'dsmm_encerrada' | 'dsmm_validacao' | 'massa' | 'massa_possivel' | 'massa_voltou';
  titulo: string;
  texto: string | null;
  demanda_id: string | null;
  problema_id: string | null;
  criado_em: string;
}
export const useAvisos = () =>
  useQuery({
    queryKey: ['suporte', 'avisos'],
    queryFn: () => api<Aviso[]>('/suporte/avisos'),
    refetchInterval: 60_000,
  });
export const useLerAvisos = () =>
  useEscritaSuporte((ids: number[]) =>
    api('/suporte/avisos/ler', { method: 'POST', body: JSON.stringify({ ids }) }),
  );

// ---------- envelhecimento ----------

/** Quanto tempo desde a data, em texto curto ("3 h", "2 d"). */
export function idade(iso: string, ate: Date = new Date()): string {
  const min = Math.max(0, (ate.getTime() - new Date(iso).getTime()) / 60_000);
  if (min < 60) return `${Math.round(min)} min`;
  const h = min / 60;
  if (h < 24) return `${Math.round(h)} h`;
  return `${Math.floor(h / 24)} d`;
}

/**
 * Cor da idade do card: até 1 dia ok, até 3 dias atenção, depois risco.
 * (Primeira versão de SLA informal; quando houver prazos por tipo, sai daqui para as Regras.)
 */
export function tomIdade(iso: string): 'ok' | 'atencao' | 'risco' {
  const h = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  return h <= 24 ? 'ok' : h <= 72 ? 'atencao' : 'risco';
}
