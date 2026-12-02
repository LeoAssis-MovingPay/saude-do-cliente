/**
 * Regras de negócio do Jira da MovingPay, num lugar só (API, worker e tela usam as mesmas).
 *
 * - SUP (suporte, service desk): primeiro contato com o cliente, tem que ser rápido.
 * - DSMM (desenvolvimento): bug ou pedido; pode demorar mais.
 * - "Nova função" no SUP, Feature e Melhoria no DSMM são pedidos do cliente: abertos não pesam,
 *   entregues dão pontos.
 */

/** Projetos de desenvolvimento. Qualquer outro prefixo é tratado como suporte. */
export const PROJETOS_DEV = ['DSMM', 'DSM'] as const;

export type AreaTicket = 'suporte' | 'dev';
/** suporte: atendimento; bug: falha no produto; pedido: melhoria/feature pedida; outro: tarefa interna. */
export type NaturezaTicket = 'suporte' | 'bug' | 'pedido' | 'outro';
export type PrioridadeTicket = 'critica' | 'alta' | 'media' | 'baixa';
export type StatusTicket = 'aberto' | 'aguardando_cliente' | 'resolvido' | 'cancelado';

const sem = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

export function projetoDaChave(chave: string): string {
  return chave.split('-')[0] ?? chave;
}

export function areaDoTicket(chave: string): AreaTicket {
  return (PROJETOS_DEV as readonly string[]).includes(projetoDaChave(chave)) ? 'dev' : 'suporte';
}

const TIPOS_PEDIDO = ['melhoria', 'melhorias', 'feature', 'nova feature', 'nova funcao', 'historia'];
const TIPOS_BUG = ['bug', 'erro / correcao', 'erro', 'correcao'];

/** Natureza pelo projeto + tipo do Jira. Sem tipo, SUP é suporte e DSMM é bug (o caso mais conservador). */
export function naturezaDoTicket(chave: string, tipo?: string | null): NaturezaTicket {
  const t = tipo ? sem(tipo) : '';
  const area = areaDoTicket(chave);
  if (TIPOS_PEDIDO.includes(t)) return 'pedido';
  if (area === 'suporte') return 'suporte';
  if (!t || TIPOS_BUG.includes(t)) return 'bug';
  return 'outro';
}

/** Aceita os nomes do Jira (Altíssima, Alta, Médio...) ou os do painel. */
export function prioridadeDoJira(p: string): PrioridadeTicket | null {
  const t = sem(p);
  if (['critica', 'altissima', 'highest', 'critical', 'urgente', 'blocker'].includes(t)) return 'critica';
  if (['alta', 'alto', 'high'].includes(t)) return 'alta';
  if (['media', 'medio', 'medium', 'normal'].includes(t)) return 'media';
  if (['baixa', 'baixo', 'baixissima', 'low', 'lowest', 'minor', 'trivial'].includes(t)) return 'baixa';
  return null;
}

const RESOLUCAO_NAO_FEITA = /nao sera|won.?t|cancel|duplic|rejeit|recus|invalid|nao procede|descart/;

/** Ticket fechado sem entregar (cancelado, duplicado, não será feito). */
export function resolucaoNaoFeita(resolucao?: string | null): boolean {
  return !!resolucao && RESOLUCAO_NAO_FEITA.test(sem(resolucao));
}

/**
 * Status do painel a partir do Jira. `status_categoria` (new | indeterminate | done) manda;
 * o nome do status só distingue "esperando o cliente".
 */
export function statusDoJira(
  categoria: 'new' | 'indeterminate' | 'done',
  nomeStatus?: string | null,
  resolucao?: string | null,
): StatusTicket {
  if (categoria === 'done') return resolucaoNaoFeita(resolucao) ? 'cancelado' : 'resolvido';
  const n = nomeStatus ? sem(nomeStatus) : '';
  if (/aguardando (o )?cliente|pendente (do |de )?cliente|waiting for customer|retorno do cliente/.test(n))
    return 'aguardando_cliente';
  return 'aberto';
}

export function urlJira(base: string, chave: string): string {
  return `${base.replace(/\/$/, '')}/browse/${chave}`;
}
