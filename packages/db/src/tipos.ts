import type { ColumnType, Generated, Insertable, Selectable, Updateable } from 'kysely';

/**
 * Tipos das tabelas, espelhando as migrações. Ao criar uma migração, atualize aqui.
 * (Opcional: gerar com kysely-codegen a partir de um banco migrado.)
 */

type Timestamp = ColumnType<Date, Date | string, Date | string>;
type CriadoEm = ColumnType<Date, Date | string | undefined, never>;
type AtualizadoEm = ColumnType<Date, Date | string | undefined, Date | string>;
type Json<T = unknown> = ColumnType<T, string | T, string | T>;

export const SEM_VINCULO = '_sem_vinculo';

export interface EmpresasTable {
  id: Generated<string>;
  customer_id: string | null;
  nome: string;
  cnpj: string | null;
  responsavel: string | null;
  jira_organizacao: string | null;
  ativo: Generated<boolean>;
  criado_em: CriadoEm;
  atualizado_em: AtualizadoEm;
  oculta: Generated<boolean>;
  oculta_em: Timestamp | null;
  oculta_por: string | null;
  oculta_motivo: string | null;
  interna: Generated<boolean>;
  /** Não registra URs: fora da registradora. */
  nao_usa_ur: Generated<boolean>;
}

/** Quem está em caso crítico na registradora e a demanda aberta por isso. */
export interface RegistradoraCriticosTable {
  empresa_id: string;
  demanda_id: string | null;
  desde: CriadoEm;
}

export interface UsuariosTable {
  id: Generated<string>;
  empresa_id: string;
  nome: string;
  area: string | null;
  telefone: string | null;
  email: string | null;
  jira_account_id: string | null;
  chatwoot_contact_id: number | null;
  ativo: Generated<boolean>;
  interno: Generated<boolean>;
  criado_em: CriadoEm;
  atualizado_em: AtualizadoEm;
}

export interface PendenciasCadastroTable {
  id: Generated<string>;
  tipo: 'empresa' | 'grupo' | 'usuario' | 'ticket';
  ref: string;
  motivo: string;
  origem: string;
  status: Generated<'aberta' | 'resolvida' | 'ignorada'>;
  detalhe: Json<Record<string, unknown>>;
  usuario_id: string | null;
  grupo_jid: string | null;
  ocorrencias: Generated<number>;
  resolucao: string | null;
  resolvida_por: string | null;
  resolvida_em: Timestamp | null;
  criado_em: CriadoEm;
  atualizado_em: AtualizadoEm;
}

export interface GruposTable {
  jid: string;
  empresa_id: string | null;
  nome: string | null;
  chatwoot_conversation_id: number | null;
  criado_em: CriadoEm;
  atualizado_em: AtualizadoEm;
}

export interface MotivosTable {
  codigo: string;
  descricao: string;
  ativo: Generated<boolean>;
}

export interface LotesIngestaoTable {
  lote_id: string;
  fonte: 'whatsapp' | 'jira';
  recebido_em: CriadoEm;
  resumo: Json;
}

export interface MensagensTable {
  msg_id: string;
  enviada_em: Timestamp;
  conversa_id: string;
  atendimento_ref: string;
  telefone: string;
  lado: 'cliente' | 'suporte';
  usuario_id: string | null;
  empresa_id: string | null;
  responde_a: string | null;
  recebido_em: CriadoEm;
}

export interface AtendimentosTable {
  atendimento_ref: string;
  conversa_id: string;
  chatwoot_conversation_id: number | null;
  empresa_id: string | null;
  usuario_id: string | null;
  motivo: string;
  motivo_confianca: number | null;
  motivo_origem: Generated<'palavra_chave' | 'bot' | 'manual'>;
  resumo: string | null;
  status: 'aberto' | 'resolvido';
  inicio_em: Timestamp | null;
  primeira_resposta_em: Timestamp | null;
  primeira_resposta_seg: number | null;
  mensagens_cliente: Generated<number>;
  canal: Generated<CanalAtendimento>;
  criado_por: string | null;
  atualizado_em: AtualizadoEm;
}

export type CanalAtendimento = 'whatsapp' | 'ligacao' | 'email' | 'reuniao' | 'whatsapp_fora';

export interface ElogiosTable {
  id: Generated<string>;
  empresa_id: string;
  usuario_id: string | null;
  tipo: 'elogio' | 'feedback';
  canal: string | null;
  texto: string;
  ocorrido_em: Timestamp;
  origem: Generated<'manual' | 'grok'>;
  criado_por: string;
  criado_em: CriadoEm;
  sugestao_id: string | null;
}

export interface TpvMensalTable {
  empresa_id: string;
  /** Primeiro dia do mês. */
  mes: string;
  valor_centavos: number;
  transacoes: number | null;
  fonte: Generated<string>;
  atualizado_em: AtualizadoEm;
}

export interface TpvNiveisTable {
  letra: string;
  nome: string;
  minimo_centavos: number;
  peso: number;
}

export interface TpvConfigTable {
  id: Generated<boolean>;
  janela: Generated<'mes_fechado' | 'media_3m'>;
  alerta_queda_pct: Generated<number>;
  limites: Json<{ p1: number; p2: number; p3: number; p4: number }>;
  atualizado_por: string | null;
  atualizado_em: AtualizadoEm;
}

export interface TpvExcecoesTable {
  empresa_id: string;
  letra: string;
  motivo: string;
  valido_ate: string | null;
  criado_por: string;
  criado_em: CriadoEm;
}

export interface ConexoesTable {
  id: string;
  ok: boolean;
  latencia_ms: number | null;
  erro: string | null;
  desde: ColumnType<Date, Date | string | undefined, Date | string>;
  verificado_em: ColumnType<Date, Date | string | undefined, Date | string>;
  dados_em: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
}
export interface RotinasTable {
  id: 'tpv' | 'registradora';
  pedido_em: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  pedido_por: string | null;
  completo: Generated<boolean>;
  inicio_em: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  atualizado_em: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  fim_em: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  ok: boolean | null;
  ok_em: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  progresso: number | null;
  mensagem: string | null;
}
export interface UsoMensalTable {
  empresa_id: string;
  /** Primeiro dia do mês. */
  mes: string;
  transacoes: number | null;
  urs: number | null;
  fonte: Generated<string>;
  atualizado_em: AtualizadoEm;
}

export interface UsoConfigTable {
  id: Generated<boolean>;
  regras: Json;
  atualizado_por: string | null;
  atualizado_em: AtualizadoEm;
}

export interface RegistradoraSituacaoTable {
  empresa_id: string;
  registradora: string;
  credencial: Generated<'ok' | 'recusada' | 'sem_token'>;
  ultima_ur: Timestamp | null;
  motivos: Json;
  lojas: Json;
  referencias: Json;
  lido_em: AtualizadoEm;
}

export interface RegistradoraDetalhesTable {
  empresa_id: string;
  registradora: string;
  dia: string;
  /** 'aceita' ou o código do motivo de ter parado. */
  motivo: string;
  bandeira: string;
  urs: number;
}

export interface RegistradoraDiasTable {
  empresa_id: string;
  registradora: string;
  dia: string;
  parcelas: number | null;
  parcelas_com_ur: number | null;
  urs: number;
  aceitas: number;
}

export type PapelConta = 'usuario' | 'admin';

export interface ContasTable {
  id: Generated<string>;
  nome: string;
  email: string;
  senha_hash: string;
  foto: string | null;
  papel: Generated<PapelConta>;
  ativo: Generated<boolean>;
  trocar_senha: Generated<boolean>;
  ultimo_login_em: Timestamp | null;
  criado_por: string | null;
  criado_em: CriadoEm;
  atualizado_em: AtualizadoEm;
}

export interface TokensContaTable {
  token_hash: string;
  conta_id: string;
  tipo: 'convite' | 'redefinir';
  expira_em: Timestamp;
  usado_em: Timestamp | null;
  criado_por: string | null;
  criado_em: CriadoEm;
}

export interface LogsTable {
  id: ColumnType<string, never, never>;
  nivel: 'info' | 'aviso' | 'erro';
  origem: string;
  mensagem: string;
  detalhes: Json | null;
  enviado_por: string | null;
  ocorrido_em: ColumnType<Date, Date | string | undefined, never>;
  recebido_em: CriadoEm;
}

export interface SessoesTable {
  token_hash: string;
  conta_id: string;
  criada_em: CriadoEm;
  expira_em: Timestamp;
  ultimo_uso_em: AtualizadoEm;
  ip: string | null;
  navegador: string | null;
}

export interface TicketsTable {
  chave: string;
  empresa_id: string | null;
  usuario_id: string | null;
  resumo: string | null;
  prioridade: 'critica' | 'alta' | 'media' | 'baixa';
  status: 'aberto' | 'aguardando_cliente' | 'resolvido' | 'cancelado';
  criado_em: Timestamp;
  primeira_resposta_em: Timestamp | null;
  resolvido_em: Timestamp | null;
  reaberturas: Generated<number>;
  dsmm_vinculados: Generated<string[]>;
  motivo: string | null;
  area: Generated<'suporte' | 'dev'>;
  natureza: Generated<'suporte' | 'bug' | 'pedido' | 'outro'>;
  tipo: string | null;
  status_jira: string | null;
  resolucao: string | null;
  organizacoes: ColumnType<unknown[], string | unknown[] | undefined, string | unknown[]>;
  /** De onde veio empresa_id: empresa_ref | usuario | organizacao | manual. */
  empresa_origem: string | null;
  atualizado_em: AtualizadoEm;
}

export interface SyncCursoresTable {
  fonte: string;
  cursor: Json<Record<string, unknown>>;
  atualizado_em: AtualizadoEm;
}

export interface SyncConversasTable {
  chatwoot_conversation_id: number;
  ultimo_message_id: number | null;
  ultima_atividade_em: Timestamp | null;
}

export type StatusSync = 'rodando' | 'ok' | 'parcial' | 'erro' | 'pulado';
export type GatilhoSync = 'agendado' | 'manual' | 'backfill';

export interface SyncExecucoesTable {
  id: Generated<string>;
  ciclo_id: string;
  fonte: string;
  gatilho: GatilhoSync;
  simulado: boolean;
  iniciado_em: CriadoEm;
  finalizado_em: Timestamp | null;
  status: Generated<StatusSync>;
  contagens: Json<Record<string, unknown>>;
  pares_afetados: Generated<number>;
  erro: string | null;
}

export interface EquipeInternaTable {
  telefone: string;
  nome: string | null;
  origem: Generated<string>;
  criado_em: CriadoEm;
}

export interface EmpresasApelidosTable {
  empresa_id: string;
  apelido: string;
}

export interface TicketVinculosTable {
  de: string;
  para: string;
  tipo: string | null;
}

export interface TicketEmpresasTable {
  chave: string;
  empresa_id: string;
  via: 'direto' | 'vinculo';
}

export interface SugestoesTable {
  id: Generated<string>;
  chave: string;
  tipo: 'atrito' | 'vinculo' | 'motivo' | 'elogio';
  status: Generated<'pendente' | 'aprovada' | 'rejeitada'>;
  empresa_id: string | null;
  confianca: number | null;
  payload: Json;
  criada_em: CriadoEm;
  decidida_em: Timestamp | null;
  decidida_por: string | null;
}

export interface AtritosTable {
  id: Generated<string>;
  empresa_id: string;
  usuario_id: string | null;
  tipo: string;
  gravidade: 'baixa' | 'media' | 'alta' | 'altissima';
  motivo: string | null;
  titulo: string;
  descricao: string | null;
  referencia: string | null;
  ocorrido_em: Timestamp;
  resolvido_em: Timestamp | null;
  origem: 'manual' | 'grok';
  sugestao_id: string | null;
  criado_por: string;
  criado_em: CriadoEm;
}

export interface AjustesManuaisTable {
  id: Generated<string>;
  empresa_id: string;
  usuario_id: string | null;
  valor: number;
  nota: string;
  criado_por: string;
  criado_em: CriadoEm;
}

export interface NotasTable {
  id: Generated<string>;
  empresa_id: string;
  usuario_id: string | null;
  texto: string;
  autor: string;
  criado_em: CriadoEm;
}

export interface MetricasDiariasTable {
  empresa_id: string;
  usuario_id: string;
  dia: ColumnType<string, string, string>;
  mensagens_cliente: Generated<number>;
  atendimentos: Generated<number>;
  tickets_criados: Generated<number>;
  soma_primeira_resposta_seg: Generated<number>;
  n_primeira_resposta: Generated<number>;
  motivos: Json<Record<string, number>>;
  atualizado_em: AtualizadoEm;
}

export interface ConfigScoreTable {
  versao: string;
  config: Json;
  ativa: Generated<boolean>;
  criada_em: CriadoEm;
  criada_por: string | null;
}

export type EntidadeTipo = 'empresa' | 'usuario';

export interface ContextoSaude {
  temCriticoAberto?: boolean;
  temAtritoAltoAtivo?: boolean;
  motivoPrincipal?: string | null;
}

export interface SaudeSnapshotsTable {
  entidade_tipo: EntidadeTipo;
  entidade_id: string;
  calculado_em: Timestamp;
  score: number;
  faixa: string;
  componentes: Json;
  versao_regras: string;
}

export interface SaudeAtualTable {
  entidade_tipo: EntidadeTipo;
  entidade_id: string;
  score: number | null;
  faixa: string;
  faixa_anterior: string | null;
  tendencia_7d: Generated<number>;
  componentes: Json;
  contexto: Json<ContextoSaude>;
  versao_regras: string;
  calculado_em: Timestamp;
  faixa_mudou_em: Timestamp | null;
}

export interface AcoesTable {
  chave: string;
  tipo: string;
  chatwoot_conversation_id: number | null;
  empresa_id: string | null;
  usuario_id: string | null;
  de: Json | null;
  para: Json | null;
  baseado_em_score: number | null;
  resultado: 'ok' | 'erro';
  erro: string | null;
  executado_em: Timestamp;
  registrado_em: CriadoEm;
}

export interface RelatoriosSemanaisTable {
  semana: string;
  resumo: string;
  gerado_em: AtualizadoEm;
}

export type StatusDemanda =
  | 'triagem'
  | 'sem_dono'
  | 'em_andamento'
  | 'aguardando_cliente'
  | 'aguardando_dev'
  | 'concluida'
  | 'descartada';
export type PrioridadeDemanda = 'critica' | 'alta' | 'media' | 'baixa';

export interface DemandasTable {
  id: Generated<string>;
  titulo: string;
  descricao: string | null;
  origem: Generated<'manual' | 'slack' | 'whatsapp' | 'jira'>;
  origem_ref: string | null;
  origem_link: string | null;
  status: Generated<StatusDemanda>;
  prioridade: Generated<PrioridadeDemanda>;
  empresa_id: string | null;
  solicitante: string | null;
  dono_id: string | null;
  ticket_chave: string | null;
  prazo_em: Timestamp | null;
  criado_por: string | null;
  criado_em: CriadoEm;
  atualizado_em: AtualizadoEm;
  status_desde: ColumnType<Date, Date | string | undefined, Date | string>;
  concluida_em: Timestamp | null;
  assunto: string | null;
  assunto_rotulo: string | null;
  conversa_ref: string | null;
  contexto: Json | null;
  problema_id: string | null;
  dsmm_chave: string | null;
  dsmm_status: string | null;
  dsmm_fase: FaseDsmmTabela | null;
  /** SugestaoEncerrar: a rotina acha que já está resolvida. */
  encerrar: Json | null;
  contexto_pedido_em: Timestamp | null;
}

export type FaseDsmmTabela = 'dev' | 'validacao' | 'concluida' | 'encerrada';
export type TipoEventoDemanda =
  | 'criada'
  | 'status'
  | 'dono'
  | 'comentario'
  | 'campo'
  | 'impedimento'
  | 'dsmm'
  | 'massa'
  | 'cliente';

export interface ProblemasMassaTable {
  id: Generated<string>;
  assunto: string;
  rotulo: string;
  nivel: 'possivel' | 'massa';
  /** arquivado = fechado, mas o painel avisa se voltar; descartado = o assunto não conta mais. */
  status: Generated<'aberto' | 'arquivado' | 'descartado'>;
  dsmm_chave: string | null;
  criado_em: CriadoEm;
  /** Quando e quem arquivou ou descartou. */
  resolvido_em: Timestamp | null;
  resolvido_por: string | null;
  dono_id: string | null;
  observacao: string | null;
  voltas: Generated<number>;
  voltou_em: Timestamp | null;
  /** O problema principal, quando este é a mesma causa com outro assunto. */
  vinculado_a: string | null;
}

export interface ConversasEsperaTable {
  conversa_ref: string;
  nome: string | null;
  empresa_id: string | null;
  link: string | null;
  ultima_msg_ref: string;
  ultima_em: Timestamp;
  esperando_desde: Timestamp | null;
  autor: string | null;
  trecho: string | null;
  dispensada_msg: string | null;
  dispensada_por: string | null;
  encerrada_em: Timestamp | null;
  encerrada_motivo: string | null;
  encerrada_texto: string | null;
  reaberta_msg: string | null;
  atualizado_em: AtualizadoEm;
}

export interface AvisosTable {
  id: Generated<number>;
  tipo: 'dsmm_concluida' | 'dsmm_encerrada' | 'dsmm_validacao' | 'massa' | 'massa_possivel' | 'massa_voltou';
  titulo: string;
  texto: string | null;
  conta_id: string | null;
  demanda_id: string | null;
  problema_id: string | null;
  criado_em: CriadoEm;
}

export interface AvisosLidosTable {
  aviso_id: number;
  conta_id: string;
  lido_em: CriadoEm;
}

export interface SuporteRotinaTable {
  id: boolean;
  ultima_foto: Timestamp | null;
  dsmm_lida_em: Timestamp | null;
  dsmm_erro: string | null;
  pedido_em: Timestamp | null;
  revisao_em: Timestamp | null;
  revisao_pedido_em: Timestamp | null;
}

export interface SuporteRegrasTable {
  id: boolean;
  regras: Json;
  atualizado_por: string | null;
  atualizado_em: Timestamp | null;
}

export interface SuporteParticipantesTable {
  telefone: string;
  conversa_ref: string;
  nome: string | null;
  visto_em: AtualizadoEm;
}

export interface EquipeDescartesTable {
  telefone: string;
  criado_em: CriadoEm;
}

export interface DemandaEventosTable {
  id: Generated<string>;
  demanda_id: string;
  tipo: TipoEventoDemanda;
  texto: string;
  autor: string | null;
  criado_em: CriadoEm;
}

export interface ImpedimentosTable {
  id: Generated<string>;
  titulo: string;
  descricao: string | null;
  tipo: Generated<'acesso' | 'infraestrutura' | 'ferramenta' | 'dependencia' | 'processo' | 'outro'>;
  recurso: string | null;
  alcance: Generated<'pessoa' | 'time'>;
  responsavel: string | null;
  status: Generated<'aberto' | 'escalado' | 'resolvido'>;
  reportado_por: string | null;
  origem: Generated<'manual' | 'slack'>;
  origem_ref: string | null;
  origem_link: string | null;
  resolucao: string | null;
  criado_em: CriadoEm;
  escalado_em: Timestamp | null;
  resolvido_em: Timestamp | null;
  atualizado_em: AtualizadoEm;
}

export interface DemandaImpedimentosTable {
  demanda_id: string;
  impedimento_id: string;
  criado_em: CriadoEm;
}

export interface DB {
  empresas: EmpresasTable;
  usuarios: UsuariosTable;
  grupos: GruposTable;
  pendencias_cadastro: PendenciasCadastroTable;
  motivos: MotivosTable;
  lotes_ingestao: LotesIngestaoTable;
  mensagens: MensagensTable;
  atendimentos: AtendimentosTable;
  tickets: TicketsTable;
  ticket_vinculos: TicketVinculosTable;
  sync_cursores: SyncCursoresTable;
  sync_conversas: SyncConversasTable;
  sync_execucoes: SyncExecucoesTable;
  equipe_interna: EquipeInternaTable;
  empresas_apelidos: EmpresasApelidosTable;
  ticket_empresas: TicketEmpresasTable;
  sugestoes: SugestoesTable;
  atritos: AtritosTable;
  elogios: ElogiosTable;
  tpv_mensal: TpvMensalTable;
  tpv_niveis: TpvNiveisTable;
  tpv_config: TpvConfigTable;
  tpv_excecoes: TpvExcecoesTable;
  conexoes: ConexoesTable;
  rotinas: RotinasTable;
  uso_mensal: UsoMensalTable;
  uso_config: UsoConfigTable;
  uso_excecoes: TpvExcecoesTable;
  registradora_situacao: RegistradoraSituacaoTable;
  registradora_dias: RegistradoraDiasTable;
  registradora_detalhes: RegistradoraDetalhesTable;
  contas: ContasTable;
  sessoes: SessoesTable;
  tokens_conta: TokensContaTable;
  logs: LogsTable;
  ajustes_manuais: AjustesManuaisTable;
  notas: NotasTable;
  metricas_diarias: MetricasDiariasTable;
  config_score: ConfigScoreTable;
  saude_snapshots: SaudeSnapshotsTable;
  saude_atual: SaudeAtualTable;
  acoes: AcoesTable;
  relatorios_semanais: RelatoriosSemanaisTable;
  demandas: DemandasTable;
  demanda_eventos: DemandaEventosTable;
  registradora_criticos: RegistradoraCriticosTable;
  impedimentos: ImpedimentosTable;
  demanda_impedimentos: DemandaImpedimentosTable;
  problemas_massa: ProblemasMassaTable;
  conversas_espera: ConversasEsperaTable;
  avisos: AvisosTable;
  avisos_lidos: AvisosLidosTable;
  suporte_rotina: SuporteRotinaTable;
  suporte_regras: SuporteRegrasTable;
  suporte_participantes: SuporteParticipantesTable;
  equipe_descartes: EquipeDescartesTable;
}

export type Empresa = Selectable<EmpresasTable>;
export type Usuario = Selectable<UsuariosTable>;
export type NovaEmpresa = Insertable<EmpresasTable>;
export type NovoUsuario = Insertable<UsuariosTable>;
export type AtualizacaoUsuario = Updateable<UsuariosTable>;
export type Atrito = Selectable<AtritosTable>;
export type SaudeAtual = Selectable<SaudeAtualTable>;
