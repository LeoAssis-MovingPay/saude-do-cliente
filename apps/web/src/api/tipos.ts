import type {
  ComponenteScore,
  FaixaSaude as Faixa,
  Gravidade,
  RegrasScore,
  RegrasUso,
} from '@saude/contracts';
import type { DadosDemanda, OrigemDemanda, PrioridadeDemanda, StatusDemanda } from './suporte';

export interface SaudeAtual {
  /** null = sem dados para medir */
  score: number | null;
  faixa: Faixa;
  tendencia_7d: number;
  componentes: ComponenteScore[];
  calculado_em: string;
}

export interface EmpresaLista {
  id: string;
  nome: string;
  responsavel: string | null;
  score: number | null;
  faixa: Faixa | null;
  tendencia_7d: number | null;
  usuarios: number;
  msgs_7d: number;
  tickets_abertos: number;
  primeira_resposta_seg: number | null;
  motivo_principal: string | null;
  /** Score das últimas 8 semanas, da mais antiga para a atual (null = sem cálculo na semana). */
  semanas: (number | null)[] | null;
  tpv: TpvEmpresa | null;
  oculta_em?: string | null;
  oculta_por?: string | null;
  /** Por que foi ocultada (ex.: "Sem interação"). */
  oculta_motivo?: string | null;
  /** Empresa da própria MovingPay (teste, homologação, grupo interno). */
  interna?: boolean;
}

/** As três abas de Empresas. */
export type GrupoEmpresas = 'normais' | 'ocultas' | 'internas';

export type ClassePrioridade = 'P1' | 'P2' | 'P3' | 'P4' | 'P5';

/** TPV, nível e prioridade de uma empresa (valores em centavos). */
export interface TpvEmpresa {
  mes: string;
  atual: number | null;
  anterior: number | null;
  mediaAnterior3: number | null;
  media3: number | null;
  referencia: number | null;
  variacaoPct: number | null;
  vsMediaPct: number | null;
  alertaQueda: boolean;
  nivel: { letra: string; nome: string; peso: number } | null;
  excecao: { letra: string; motivo: string; valido_ate: string | null; criado_por: string } | null;
  uso: {
    indice: number | null;
    nivel: { letra: string; peso: number } | null;
    excecao: { letra: string; motivo: string; valido_ate: string | null; criado_por: string } | null;
    transacoes: number | null;
    urs: number | null;
  } | null;
  /** Quem dá o peso da prioridade (Regras > Uso e prioridade). */
  prioridadePor: 'tpv' | 'uso';
  peso: number;
  prioridade: { falta: number; valor: number; classe: ClassePrioridade };
  participacaoPct: number | null;
  posicao: number | null;
}

/** Tela TPV: valores em centavos, um por mês de `meses`. */
export interface CarteiraTpv {
  mes: string;
  meses: string[];
  alerta_queda_pct: number;
  niveis: { letra: string; nome: string }[];
  ultimo_envio: { em: string | null; mes: string | null };
  empresas: {
    id: string;
    nome: string;
    nivel: string | null;
    fixo: boolean;
    vs_media_pct: number | null;
    alerta_queda: boolean;
    transacoes: number | null;
    serie: (number | null)[];
  }[];
  sem_tpv: number;
}

export type SituacaoRegistradora = 'critico' | 'atencao' | 'em_dia' | 'sem_dados';
export interface NotaRegistradora {
  nota: number | null;
  situacao: SituacaoRegistradora;
  critico: string | null;
  parcelas: number | null;
  parcelasComUr: number | null;
  coberturaPct: number | null;
  urs: number;
  paradas: number;
  paradasPct: number | null;
  diasSemUr: number;
  registradoras: string[];
  credencial: 'ok' | 'recusada' | 'sem_token';
  ultima_ur: string | null;
  lido_em: string;
  desconto_saude: number;
}
export interface CarteiraRegistradora {
  empresas: (NotaRegistradora & { id: string; nome: string; motivo: string | null })[];
  dias: {
    dia: string;
    urs: number;
    aceitas: number;
    parcelas: number | null;
    parcelasComUr: number | null;
  }[];
  motivos: { texto: string; acao: string; urs: number; clientes: number; desde: string }[];
  por_registradora: { nome: string; clientes: number; criticos: number; urs: number; paradas: number }[];
  urs_por_mes: { mes: string; urs: number }[];
  sem_registradora: number;
  lido_em: string | null;
  carencia_dias_uteis: number;
}
export interface RegistradoraEmpresa extends NotaRegistradora {
  partes: { texto: string; pontos: number }[];
  motivos: {
    codigo: string;
    texto: string;
    acao: string;
    urs: number;
    desde: string;
    ate: string | null;
    lojas: number | null;
    maior: number | null;
    http: number[];
  }[];
  dias: { dia: string; urs: number; aceitas: number }[];
  carencia_dias_uteis: number;
}
/** Página de URs da empresa. registradora null = não usa, ou a rotina ainda não leu. */
export interface UrsDaEmpresa {
  empresa: { id: string; nome: string; nao_usa_ur: boolean };
  registradora:
    | (Omit<RegistradoraEmpresa, 'dias'> & {
        dias: {
          dia: string;
          urs: number;
          aceitas: number;
          parcelas: number | null;
          parcelasComUr: number | null;
          na_carencia: boolean;
          motivo: string | null;
        }[];
        de: string;
        ate: string;
        tem_detalhe: boolean;
        bandeiras: { codigo: string; nome: string; urs: number; paradas: number }[];
        urs_por_mes: { mes: string; urs: number }[];
        consultas: string[];
      })
    | null;
  demandas?: {
    id: string;
    titulo: string;
    status: StatusDemanda;
    criado_em: string;
    dono_nome: string | null;
  }[];
  nova_demanda?: DadosDemanda & { titulo: string };
}

export interface ExcecaoDeUso {
  empresa_id: string;
  empresa_nome: string;
  letra: string;
  motivo: string;
  valido_ate: string | null;
  criado_por: string;
  criado_em: string;
  vencida: boolean;
}
export interface PainelRegras {
  score: RegrasScore;
  score_padrao: RegrasScore;
  versao: string;
  historico: { versao: string; criada_por: string | null; criada_em: string; ativa: boolean }[];
  uso: RegrasUso;
  uso_por: string | null;
  uso_em: string | null;
  tpv: PainelTpv;
  excecoes_uso: ExcecaoDeUso[];
}
interface PrioridadeSimulada {
  falta: number;
  valor: number;
  classe: ClassePrioridade;
}
export interface SimulacaoUso {
  mes: string;
  com_transacoes: number;
  com_urs: number;
  linhas: {
    id: string;
    nome: string;
    score: number | null;
    indice: number | null;
    transacoes: number | null;
    urs: number | null;
    fixo: boolean;
    nivel_antes: string | null;
    nivel_depois: string | null;
    /** Com as regras salvas e com as do rascunho. */
    antes: PrioridadeSimulada;
    depois: PrioridadeSimulada;
  }[];
}

export interface PainelTpv {
  niveis: { letra: string; nome: string; minimo_centavos: number; peso: number }[];
  config: {
    janela: 'mes_fechado' | 'media_3m';
    alerta_queda_pct: number;
    limites: { p1: number; p2: number; p3: number; p4: number };
    atualizado_por: string | null;
    atualizado_em: string;
  };
  excecoes: {
    empresa_id: string;
    empresa_nome: string;
    letra: string;
    motivo: string;
    valido_ate: string | null;
    criado_por: string;
    criado_em: string;
    vencida: boolean;
  }[];
  distribuicao: { letra: string; empresas: number; centavos: number }[];
  sem_tpv: number;
  mes: string;
  total_centavos: number;
  ultimo_envio: { em: string | null; mes: string | null };
}

export interface UsuarioLista {
  id: string;
  empresa_id: string;
  email: string | null;
  jira_account_id: string | null;
  chatwoot_contact_id: number | null;
  ativo: boolean;
  interno: boolean;
  nome: string;
  area: string | null;
  telefone: string | null;
  score: number | null;
  faixa: Faixa | null;
  tendencia_7d: number | null;
}

export interface Atrito {
  id: string;
  titulo: string;
  gravidade: Gravidade;
  descricao: string | null;
  ocorrido_em: string;
  resolvido_em: string | null;
  origem: 'manual' | 'grok';
  criado_por: string;
}

export interface PontoHistorico {
  dia: string;
  score: number;
}

export interface DetalheEmpresa {
  empresa: {
    id: string;
    nome: string;
    responsavel: string | null;
    cnpj: string | null;
    customer_id: string | null;
    jira_organizacao: string | null;
    ativo: boolean;
    interna?: boolean;
    nao_usa_ur?: boolean;
    oculta?: boolean;
    oculta_motivo?: string | null;
  };
  saude: SaudeAtual | null;
  usuarios: UsuarioLista[];
  atritos: Atrito[];
  historico: PontoHistorico[];
  indicadores: {
    msgs_7d: number;
    msgs_media_semana: number | null;
    resposta_seg: number | null;
    resposta_geral_seg: number | null;
    sup_abertos: number;
    sup_criticos: number;
    resolucao_media_seg: number | null;
    reabertos_30d: number;
    dsmm_abertos: number;
    dsmm_chaves: string[];
    atritos_ativos: number;
    elogios_60d: number;
  } | null;
  registradora: RegistradoraEmpresa | null;
  tpv:
    | (TpvEmpresa & {
        serie: { mes: string; centavos: number | null }[];
        totalCarteira: number;
        empresasComTpv: number;
      })
    | null;
}

export interface DetalheUsuario {
  usuario: {
    id: string;
    nome: string;
    area: string | null;
    telefone: string | null;
    email: string | null;
    jira_account_id: string | null;
    chatwoot_contact_id: number | null;
    ativo: boolean;
    interno: boolean;
    empresa_id: string;
    empresa_nome: string;
  };
  saude: SaudeAtual | null;
  historico: PontoHistorico[];
  indicadores: {
    msgs_7d: number;
    msgs_30d: number;
    msgs_media_semana: number | null;
    parte_empresa_pct: number | null;
    resposta_seg: number | null;
    resposta_empresa_seg: number | null;
    atendimentos_30d: number;
    sup_abertos: number;
    sup_total: number;
    atritos_ativos: number;
    elogios_60d: number;
    ultimo_contato: string | null;
  };
  semanas: { semana: string; mensagens: number; tickets: number }[];
  motivos: { codigo: string; nome: string; vezes: number }[];
  demandas: DemandaDoUsuario[];
  tickets: {
    chave: string;
    resumo: string | null;
    area: AreaTicket;
    prioridade: 'critica' | 'alta' | 'media' | 'baixa';
    status: 'aberto' | 'aguardando_cliente' | 'resolvido' | 'cancelado';
    status_jira: string | null;
    criado_em: string;
    resolvido_em: string | null;
    dsmm_vinculados: string[] | null;
  }[];
  atritos: Atrito[];
  atendimentos: {
    atendimento_ref: string;
    canal: string;
    motivo: string | null;
    motivo_nome: string | null;
    resumo: string | null;
    status: string;
    inicio_em: string;
    primeira_resposta_seg: number | null;
    mensagens_cliente: number;
  }[];
  anotacoes: LancamentoRecente[];
}
export interface DemandaDoUsuario {
  id: string;
  titulo: string;
  status: StatusDemanda;
  prioridade: PrioridadeDemanda;
  origem: OrigemDemanda;
  solicitante: string | null;
  criado_em: string;
  concluida_em: string | null;
  dsmm_chave: string | null;
  ticket_chave: string | null;
  dono_nome: string | null;
  resumo: string | null;
  /** Como a pessoa entra na demanda. null = é da empresa, mas não dela. */
  vinculo: 'pediu' | 'ticket' | 'conversa' | 'participou' | null;
}

export type TipoSugestao = 'atrito' | 'vinculo' | 'motivo' | 'elogio';
export type StatusSugestao = 'pendente' | 'aprovada' | 'rejeitada';

/** Sugestão do Grok: pendente ou já decidida (histórico). */
export interface SugestaoPendente {
  id: string;
  tipo: TipoSugestao;
  status: StatusSugestao;
  decidida_em: string | null;
  decidida_por: string | null;
  confianca: number | null;
  payload: Record<string, unknown>;
  criada_em: string;
  empresa_id: string | null;
  empresa_nome: string | null;
  /** Atrito: usuário do telefone da evidência, se já cadastrado. */
  usuario_id: string | null;
  usuario_nome: string | null;
}

export interface Motivo {
  codigo: string;
  descricao: string;
  ativo: boolean;
}

export interface LancamentoRecente {
  tipo: 'atrito' | 'interacao' | 'nota' | 'elogio' | 'feedback';
  id: string;
  empresa_id: string;
  empresa_nome: string;
  usuario_id: string | null;
  usuario_nome: string | null;
  titulo: string;
  detalhe: string | null;
  quando: string;
  por: string | null;
}

export interface VisaoGeral {
  faixas: { faixa: Faixa; n: number; media: number }[];
  sugestoes_pendentes: number;
  pendencias_entrada: number;
  ultimo_lote: { whatsapp?: string; jira?: string };
}

export interface EmpresaCadastro {
  id: string;
  customer_id: string | null;
  nome: string;
  cnpj: string | null;
  responsavel: string | null;
  jira_organizacao: string | null;
  ativo: boolean;
  interna?: boolean;
  nao_usa_ur?: boolean;
  usuarios: number;
  grupos: number;
}

export interface UsuarioCadastro {
  id: string;
  empresa_id: string;
  empresa_nome: string;
  nome: string;
  area: string | null;
  telefone: string | null;
  email: string | null;
  jira_account_id: string | null;
  chatwoot_contact_id: number | null;
  ativo: boolean;
  interno: boolean;
}

export interface GrupoCadastro {
  jid: string;
  nome: string | null;
  empresa_id: string | null;
  empresa_nome: string | null;
  criado_em: string;
}

export interface UsuarioMonitorado {
  id: string;
  nome: string;
  area: string | null;
  telefone: string | null;
  email: string | null;
  ativo: boolean;
  interno: boolean;
  chatwoot_contact_id: number | null;
  jira_account_id: string | null;
  empresa_id: string;
  empresa_nome: string;
  score: number | null;
  faixa: Faixa | null;
  tendencia_7d: number | null;
  motivo_principal: string | null;
}

export interface PaginaUsuarios {
  itens: UsuarioMonitorado[];
  total: number;
  pagina: number;
  limite: number;
  por_faixa: Record<string, number>;
  /** Times (áreas) de quem está no filtro atual, com quantas pessoas e a média de saúde. */
  times: { valor: string; nome: string; n: number; media: number | null }[];
}

export interface PendenciaCadastro {
  id: string;
  tipo: 'empresa' | 'grupo' | 'usuario' | 'ticket';
  ref: string;
  motivo: string;
  origem: string;
  status: 'aberta' | 'resolvida' | 'ignorada';
  detalhe: {
    texto?: string;
    registro?: Record<string, unknown> & {
      nome?: string | null;
      telefone?: string | null;
      email?: string | null;
    };
    sugestao?: { id: string; nome: string } | null;
    empresas_dos_grupos?: { id: string; nome: string }[];
    empresa_atual?: { id: string; nome: string };
    empresa_nova?: { id: string; nome: string };
    usuarios?: { id: string; nome: string; empresa: string }[];
  };
  ocorrencias: number;
  usuario_id: string | null;
  usuario_nome: string | null;
  usuario_empresa_id: string | null;
  usuario_empresa_nome: string | null;
  usuario_telefone: string | null;
  usuario_email: string | null;
  usuario_area: string | null;
  usuario_jira_account_id: string | null;
  usuario_chatwoot_contact_id: number | null;
  usuario_ativo: boolean | null;
  usuario_interno: boolean | null;
  grupo_jid: string | null;
  grupo_nome: string | null;
  resolucao: string | null;
  resolvida_por: string | null;
  resolvida_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

export interface PaginaPendencias {
  itens: PendenciaCadastro[];
  total: number;
  pagina: number;
  limite: number;
  por_motivo: Record<string, number>;
}

export interface Inicio {
  indicadores: {
    dias: number;
    saude_media: { valor: number | null; delta: number | null };
    em_risco: { valor: number; de: number; delta: number | null };
    empresas: { total: number; com_dados: number };
    faixas: Record<string, number>;
    resposta_whatsapp: {
      media_seg: number | null;
      p80_seg: number | null;
      atendimentos: number;
      delta_seg: number | null;
    };
    resposta_jira: { media_seg: number | null; tickets: number; delta_seg: number | null };
    tickets_abertos: number;
    sugestoes_pendentes: number;
    pendencias_entrada: number;
  };
  evolucao: {
    periodo: string;
    unidade: 'semana' | 'mes';
    pontos: { inicio: string; media: number | null; risco: number; atencao: number }[];
  };
  mudancas: {
    id: string;
    nome: string;
    score: number | null;
    faixa: Faixa;
    faixa_anterior: Faixa | null;
    faixa_mudou_em: string;
  }[];
  motivos: { codigo: string; descricao: string | null; n: number }[];
  volume: { id: string; nome: string; mensagens: number; tickets: number }[];
  atencao: {
    id: string;
    nome: string;
    responsavel: string | null;
    score: number;
    faixa: Faixa;
    tendencia_7d: number;
    motivo_principal: string | null;
    mensagens: number;
    tickets_abertos: number;
    resposta_seg: number | null;
    tpv: TpvEmpresa | null;
  }[];
  destaques: {
    itens: {
      tipo: 'atrito' | 'ticket_resolvido' | 'caiu_faixa' | 'subiu_faixa' | 'sugestao' | 'ajuste';
      rotulo: string;
      gravidade?: string;
      empresa_id: string | null;
      empresa: string | null;
      titulo: string;
      descricao: string | null;
      quando: string;
    }[];
    resumo: {
      atritos_novos: number;
      criticos_resolvidos: number;
      mudancas_de_faixa: number;
      sugestoes: number;
    };
  };
  resumo: { semana: string; resumo: string; gerado_em: string } | null;
}

export type AreaTicket = 'suporte' | 'dev';
export type NaturezaTicket = 'suporte' | 'bug' | 'pedido' | 'outro';

export interface TicketVinculado {
  chave: string;
  area: AreaTicket;
  natureza: NaturezaTicket;
  status: string;
  prioridade: string;
  resumo: string | null;
}

export interface TicketLista {
  chave: string;
  resumo: string | null;
  area: AreaTicket;
  natureza: NaturezaTicket;
  tipo: string | null;
  prioridade: 'critica' | 'alta' | 'media' | 'baixa';
  status: 'aberto' | 'aguardando_cliente' | 'resolvido' | 'cancelado';
  status_jira: string | null;
  resolucao: string | null;
  criado_em: string;
  primeira_resposta_em: string | null;
  resolvido_em: string | null;
  reaberturas: number;
  empresas: { id: string; nome: string; via: 'direto' | 'vinculo' }[];
  vinculos: TicketVinculado[];
}

export interface PaginaTickets {
  itens: TicketLista[];
  total: number;
  pagina: number;
  limite: number;
  resumo: { area: AreaTicket; natureza: NaturezaTicket; abertos: number; total: number }[];
  jira_url: string;
}

export interface DetalheTicket {
  ticket: TicketLista;
  nos: (
    | {
        chave: string;
        resumo: string | null;
        area: AreaTicket;
        natureza: NaturezaTicket;
        status: string;
        prioridade: string;
        criado_em: string;
        resolvido_em: string | null;
        empresas: { id: string; nome: string }[];
        desconhecido?: undefined;
      }
    | { chave: string; desconhecido: true }
  )[];
  arestas: { de: string; para: string; tipo: string | null }[];
  jira_url: string;
}

/** GET /sugestoes/contagem: quantas por situação e tipo. */
export type ContagemSugestoes = Record<StatusSugestao, Partial<Record<TipoSugestao, number>>>;

// ---------- Saúde de cada fonte (Logs → botão da fonte) ----------

export type FonteSaude = 'whatsapp' | 'jira' | 'tpv' | 'sync';

export interface LoteFonte {
  lote_id: string;
  recebido_em: string;
  simulado: boolean;
  aceitos: number;
  duplicados: number;
  rejeitados: number;
  sem_vinculo: number;
  sup: number;
  dsmm: number;
  com_empresa: number;
}
export interface TotaisFonte {
  periodo: string;
  lotes: number;
  aceitos: number;
  duplicados: number;
  rejeitados: number;
}
export interface ItemParado {
  id: string;
  titulo: string | null;
  area: string | null;
  prioridade: string | null;
  status: string;
  criado_em: string;
  atualizado_em: string;
  empresa_id: string | null;
  empresa_nome: string | null;
}
export interface LogCurto {
  id: string;
  nivel: 'info' | 'aviso' | 'erro';
  origem: string;
  mensagem: string;
  ocorrido_em: string;
  enviado_por: string | null;
}
export interface ExecucaoSync {
  id: string;
  ciclo_id: string;
  fonte: string;
  gatilho: string;
  simulado: boolean;
  iniciado_em: string;
  finalizado_em: string | null;
  status: 'rodando' | 'ok' | 'parcial' | 'erro' | 'pulado';
  contagens: Record<string, number> | null;
  pares_afetados: number | null;
  erro: string | null;
}
export interface SaudeFonteDados {
  fonte: FonteSaude;
  dias: number;
  integracao: {
    id: string;
    nome: string;
    descricao: string;
    luz: 'verde' | 'amarelo' | 'vermelho' | 'cinza';
    motivo: string;
    ultimo: string | null;
  } | null;
  logs: LogCurto[];
  // whatsapp e jira
  lotes?: LoteFonte[];
  totais?: Record<string, TotaisFonte>;
  rejeitados?: { lote_id: string; recebido_em: string; chave: string | null; erro: string | null }[];
  parados?: ItemParado[];
  parados_total?: number;
  // tpv
  meses?: { mes: string; empresas: number; total_centavos: number; atualizado_em: string }[];
  // sync
  execucoes?: ExecucaoSync[];
}

export interface RotinaDoServidor {
  id: 'tpv' | 'registradora';
  nome: string;
  estado: 'nunca' | 'na_fila' | 'rodando' | 'parada' | 'ok' | 'erro';
  progresso: number | null;
  mensagem: string | null;
  pedido_por: string | null;
  ok_em: string | null;
}

export interface AndamentoRecalculo {
  metricas_pendentes: number;
  saude_pendentes: number;
  concluido: boolean;
  pares?: number;
}
