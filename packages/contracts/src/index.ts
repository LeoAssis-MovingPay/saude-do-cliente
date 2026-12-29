export * from './comum';
export * from './motivos';
export * from './sugestoes';
export * from './ingestao';
export * from './saude';
export * from './acoes';
export * from './cadastro';
export * from './entrada';
export * from './jira';
export * from './sync';
export * from './lancamentos';
export * from './tpv';
export * from './uso';
export * from './conexoes';
export * from './rotinas';
export * from './contas';
export * from './logs';
export * from './suporte';
export * from './dsmm';
export * from './regras-suporte';

/** Nomes das filas e jobs compartilhados entre API e worker. */
export const FILAS = {
  metricas: 'metricas',
  saude: 'saude',
  manutencao: 'manutencao',
  sync: 'sync',
  suporte: 'suporte',
} as const;

export interface JobRecalcularMetricas {
  /** Trios empresa + usuário (ou "_sem_vinculo") + dia (YYYY-MM-DD, America/Sao_Paulo) afetados por uma ingestão. */
  pares: { empresa_id: string; usuario_id: string; dia: string }[];
}

export interface JobRecalcularSaude {
  usuarios: string[];
  empresas: string[];
}

export type Escopo =
  | 'ingest:write'
  | 'sugestoes:write'
  | 'saude:read'
  | 'acoes:write'
  | 'cadastro:write'
  | 'painel:read'
  | 'painel:write'
  /** Modo Suporte: criar e mexer em demandas e impedimentos (todo o time, não só admin). */
  | 'suporte:write'
  /** Gerência de contas do painel (só admin). */
  | 'contas:admin';
export * from './encerramento';
export * from './pessoas';
export * from './registradora-demanda';
