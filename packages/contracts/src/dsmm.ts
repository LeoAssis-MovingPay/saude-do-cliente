import { z } from 'zod';
import { type PrioridadeTicket, resolucaoNaoFeita } from './jira';
import type { ContextoDemanda } from './suporte';

/** Acesso de escrita ao Jira (abrir DSMM e acompanhar o status). Sem token, o painel só acompanha pelos lotes do Grok. */
export const ConfigJira = z.object({
  JIRA_URL: z.preprocess((v) => v || undefined, z.string().url().default('https://movingpay.atlassian.net')),
  JIRA_EMAIL: z.string().default(''),
  JIRA_API_TOKEN: z.string().default(''),
  JIRA_PROJETO_DEV: z.preprocess((v) => v || undefined, z.string().default('DSMM')),
});
export type ConfigJira = z.infer<typeof ConfigJira>;

export const TIPOS_DSMM = { bug: 'Bug', melhoria: 'Melhoria' } as const;
export const PRIORIDADE_NO_JIRA: Record<PrioridadeTicket, string> = {
  critica: 'Altíssima',
  alta: 'Alta',
  media: 'Médio',
  baixa: 'Baixa',
};

const secao = z.string().trim().max(8000).default('');
export const NovaDsmm = z.object({
  tipo: z.enum(['bug', 'melhoria']),
  prioridade: z.enum(['critica', 'alta', 'media', 'baixa']),
  titulo: z.string().trim().min(5).max(250),
  contexto: secao,
  problema: z.string().trim().min(5, 'descreva o problema').max(8000),
  como_replicar: secao,
  evidencias: secao,
  observacoes: secao,
});
export type NovaDsmm = z.infer<typeof NovaDsmm>;

/** As seções que as DSMMs da MovingPay já usam, nesta ordem. */
export const SECOES_DSMM = [
  ['contexto', 'Contexto'],
  ['problema', 'Problema'],
  ['como_replicar', 'Como replicar'],
  ['evidencias', 'Evidências'],
  ['observacoes', 'Observações'],
] as const;

export interface DadosRascunho {
  titulo: string;
  descricao: string | null;
  prioridade: PrioridadeTicket;
  empresa_nome: string | null;
  customer_id: string | null;
  ticket_chave: string | null;
  solicitante: string | null;
  origem_link: string | null;
  contexto: ContextoDemanda | null;
}

const horaCurta = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

/** DSMM preenchida com o que a demanda já sabe, para a pessoa revisar antes de criar. */
export function rascunhoDsmm(d: DadosRascunho): NovaDsmm {
  const c = d.contexto;
  const cliente = d.empresa_nome
    ? `${d.empresa_nome.toUpperCase()}${d.customer_id ? ` (${d.customer_id})` : ''}`
    : null;
  const jaTem = d.empresa_nome && d.titulo.toLowerCase().startsWith(d.empresa_nome.toLowerCase());
  const doCliente = (c?.trechos ?? []).filter((t) => t.lado === 'cliente');
  const evidencias = [
    c?.evidencias,
    ...doCliente.map((t) => `[${horaCurta(t.quando)}] ${t.autor ?? 'Cliente'}: ${t.texto}`),
  ];
  const contexto = [
    cliente ? `Cliente: ${cliente}.` : null,
    c?.resumo ?? null,
    d.solicitante ? `Pedido por ${d.solicitante}.` : null,
  ];
  const observacoes = [
    c?.observacoes,
    d.ticket_chave ? `Chamado de suporte: ${d.ticket_chave}` : null,
    d.origem_link ? `Conversa: ${d.origem_link}` : null,
  ];
  const junta = (v: (string | null | undefined)[], sep = '\n') => v.filter(Boolean).join(sep);
  return {
    tipo: c?.tipo_sugerido ?? 'bug',
    prioridade: d.prioridade,
    titulo: (cliente && !jaTem ? `${cliente} - ${d.titulo}` : d.titulo).slice(0, 250),
    contexto: junta(contexto, '\n\n'),
    problema: c?.problema ?? d.descricao ?? '',
    como_replicar: c?.como_replicar ?? '',
    evidencias: junta(evidencias),
    observacoes: junta(observacoes),
  };
}

/** Uma DSMM só para o problema inteiro: junta o que cada cliente contou. */
export function rascunhoDsmmMassa(p: {
  rotulo: string;
  demandas: (Pick<DadosRascunho, 'titulo' | 'empresa_nome' | 'customer_id' | 'ticket_chave' | 'contexto'> & {
    prioridade: PrioridadeTicket;
  })[];
}): NovaDsmm {
  const nome = (d: { empresa_nome: string | null; customer_id: string | null }) =>
    d.empresa_nome
      ? `${d.empresa_nome.toUpperCase()}${d.customer_id ? ` (${d.customer_id})` : ''}`
      : 'Sem empresa';
  const clientes = [...new Set(p.demandas.filter((d) => d.empresa_nome).map(nome))];
  const lista = (f: (d: (typeof p.demandas)[number]) => string | null | undefined) =>
    p.demandas
      .flatMap((d) => {
        const v = f(d);
        return v ? [`- ${nome(d)}: ${v}`] : [];
      })
      .join('\n')
      .slice(0, 8000);
  const primeiro = (f: (c: ContextoDemanda) => string | null) =>
    p.demandas.map((d) => (d.contexto ? f(d.contexto) : null)).find(Boolean) ?? '';
  const sups = [...new Set(p.demandas.flatMap((d) => d.ticket_chave ?? []))];
  const ordem = ['critica', 'alta', 'media', 'baixa'] as const;
  return {
    tipo: 'bug',
    prioridade: ordem.find((o) => p.demandas.some((d) => d.prioridade === o)) ?? 'media',
    titulo: `${p.rotulo} (${clientes.length || p.demandas.length} clientes)`.slice(0, 250),
    contexto: `O mesmo assunto chegou em ${p.demandas.length} demandas do suporte.${
      clientes.length ? `\nClientes: ${clientes.join(', ')}.` : ''
    }`,
    problema: lista((d) => d.contexto?.problema ?? d.contexto?.resumo ?? d.titulo),
    como_replicar: primeiro((c) => c.como_replicar),
    evidencias: lista((d) => d.contexto?.evidencias),
    observacoes: sups.length ? `Chamados de suporte: ${sups.join(', ')}` : '',
  };
}

/** Em que pé a DSMM está, do ponto de vista do suporte. */
export type FaseDsmm = 'dev' | 'validacao' | 'concluida' | 'encerrada';
export function faseDsmm(status: string, categoria?: string | null, resolucao?: string | null): FaseDsmm {
  const s = status
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  const fechado = categoria === 'done' || ['resolvido', 'concluido', 'cancelado', 'done'].includes(s);
  if (fechado) return s === 'cancelado' || resolucaoNaoFeita(resolucao) ? 'encerrada' : 'concluida';
  if (/production validation|validacao em producao/.test(s)) return 'validacao';
  return 'dev';
}
