import {
  type LoteJira,
  type LoteWhatsapp,
  areaDoTicket,
  naturezaDoTicket,
  statusDoJira,
} from '@saude/contracts';
import { type ParMetrica, SEM_VINCULO, type ingestao } from '@saude/db';
import { diaLocal } from '@saude/score-engine';

type LinhaMensagem = ingestao.LinhaMensagem;
type LinhaAtendimento = ingestao.LinhaAtendimento;
type LinhaTicket = ingestao.LinhaTicket;

export interface Vinculo {
  usuario_id: string;
  empresa_id: string;
}

export interface ResultadoMapeamentoWhatsapp {
  mensagens: LinhaMensagem[];
  atendimentos: LinhaAtendimento[];
  rejeitados: { chave: string; erro: string }[];
  telefonesSemVinculo: string[];
  pares: ParMetrica[];
}

/**
 * Transforma o lote do Grok em linhas de banco. Função pura: recebe os vínculos já resolvidos.
 * - Lado da mensagem vem dos participantes (padrão: cliente).
 * - Empresa vem do usuário; se o número é desconhecido, do grupo.
 * - Atendimento com motivo fora da lista é rejeitado inteiro.
 */
export function mapearWhatsapp(
  lote: LoteWhatsapp,
  telefones: Map<string, Vinculo>,
  grupos: Map<string, string>,
  motivos: Set<string>,
  fuso: string,
): ResultadoMapeamentoWhatsapp {
  const mensagens: LinhaMensagem[] = [];
  const atendimentos: LinhaAtendimento[] = [];
  const rejeitados: { chave: string; erro: string }[] = [];
  const semVinculo = new Set<string>();
  const pares = new Map<string, ParMetrica>();

  for (const c of lote.conversas) {
    const lado = new Map(c.participantes.map((p) => [p.telefone, p.lado]));
    const empresaGrupo = c.tipo === 'grupo' ? (grupos.get(c.conversa_id) ?? null) : null;
    const primeiroCliente = c.participantes.find((p) => p.lado === 'cliente');
    const empresaConversa =
      empresaGrupo ??
      (primeiroCliente ? (telefones.get(primeiroCliente.telefone)?.empresa_id ?? null) : null);

    for (const a of c.atendimentos) {
      if (!motivos.has(a.motivo)) {
        rejeitados.push({ chave: a.atendimento_ref, erro: `motivo_desconhecido: ${a.motivo}` });
        continue;
      }
      atendimentos.push({
        atendimento_ref: a.atendimento_ref,
        conversa_id: c.conversa_id,
        chatwoot_conversation_id: c.chatwoot_conversation_id ?? null,
        empresa_id: empresaConversa,
        motivo: a.motivo,
        motivo_confianca: a.motivo_confianca ?? null,
        motivo_origem: a.motivo_origem,
        resumo: a.resumo ?? null,
        status: a.status,
      });
      for (const m of a.mensagens) {
        const ladoMsg = lado.get(m.telefone) ?? 'cliente';
        const v = ladoMsg === 'cliente' ? telefones.get(m.telefone) : undefined;
        const empresa = v?.empresa_id ?? (ladoMsg === 'cliente' ? empresaConversa : null);
        if (ladoMsg === 'cliente' && !v) semVinculo.add(m.telefone);
        mensagens.push({
          msg_id: m.msg_id,
          enviada_em: m.enviada_em,
          conversa_id: c.conversa_id,
          atendimento_ref: a.atendimento_ref,
          telefone: m.telefone,
          lado: ladoMsg,
          usuario_id: v?.usuario_id ?? null,
          empresa_id: empresa,
          responde_a: m.responde_a ?? null,
        });
        if (ladoMsg === 'cliente' && empresa) {
          const par = {
            empresa_id: empresa,
            usuario_id: v?.usuario_id ?? SEM_VINCULO,
            dia: diaLocal(new Date(m.enviada_em), fuso),
          };
          pares.set(`${par.empresa_id}|${par.usuario_id}|${par.dia}`, par);
        }
      }
    }
  }
  return {
    mensagens,
    atendimentos,
    rejeitados,
    telefonesSemVinculo: [...semVinculo],
    pares: [...pares.values()],
  };
}

export type ResolvedorJira = (s: {
  jira_account_id?: string;
  email?: string;
  organizacoes?: string[];
  empresa_ref?: string;
}) => { usuario_id: string | null; empresa_id: string | null; origem: string | null };

const STATUS_PAINEL = ['aberto', 'aguardando_cliente', 'resolvido', 'cancelado'] as const;

/** Nomes/ids das organizações do ticket (formato antigo `organizacao` + `organizacoes` do JSM). */
export function organizacoesDoTicket(t: LoteJira['tickets'][number]): string[] {
  const lista = t.organizacoes.flatMap((o) =>
    typeof o === 'string' ? [o] : [o.nome, o.id === undefined ? undefined : String(o.id)],
  );
  return [...new Set([t.organizacao, ...lista].filter((v): v is string => !!v))];
}

export function solicitanteDoTicket(t: LoteJira['tickets'][number]) {
  return {
    jira_account_id: t.solicitante.jira_account_id ?? t.solicitante.account_id,
    email: t.solicitante.email,
    organizacoes: organizacoesDoTicket(t),
    empresa_ref: t.empresa_ref,
  };
}

/**
 * Lote do Jira em linhas de banco. SUP e DSMM entram; só SUP conta como interação do cliente
 * (métricas diárias). SUP sem empresa vira pendência; DSMM sem empresa é normal (herda pelos vínculos).
 */
export function mapearJira(lote: LoteJira, resolver: ResolvedorJira, motivos: Set<string>, fuso: string) {
  const tickets: LinhaTicket[] = [];
  const vinculos: { chave: string; vinculos: { chave: string; tipo?: string | null }[] }[] = [];
  const rejeitados: { chave: string; erro: string }[] = [];
  const supSemEmpresa: LoteJira['tickets'] = [];
  const pares = new Map<string, ParMetrica>();
  const usuarios = new Set<string>();
  const empresas = new Set<string>();

  for (const t of lote.tickets) {
    if (t.motivo && !motivos.has(t.motivo)) {
      rejeitados.push({ chave: t.chave, erro: `motivo_desconhecido: ${t.motivo}` });
      continue;
    }
    const area = areaDoTicket(t.chave);
    const natureza = naturezaDoTicket(t.chave, t.tipo);
    const status = (STATUS_PAINEL as readonly string[]).includes(t.status)
      ? (t.status as (typeof STATUS_PAINEL)[number])
      : statusDoJira(t.status_categoria ?? 'new', t.status, t.resolucao);
    const v = resolver(solicitanteDoTicket(t));
    const links = [
      ...t.vinculos.map((x) => ({ chave: x.chave, tipo: x.tipo ?? null })),
      ...t.dsmm_vinculados.map((c) => ({ chave: c, tipo: 'relates to' })),
    ];
    tickets.push({
      chave: t.chave,
      empresa_id: v.empresa_id,
      usuario_id: v.usuario_id,
      resumo: t.resumo ?? null,
      prioridade: t.prioridade,
      status,
      criado_em: t.criado_em,
      primeira_resposta_em: t.primeira_resposta_em ?? null,
      resolvido_em: t.resolvido_em ?? null,
      reaberturas: t.reaberturas,
      dsmm_vinculados: links.filter((l) => areaDoTicket(l.chave) === 'dev').map((l) => l.chave),
      motivo: t.motivo ?? null,
      area,
      natureza,
      tipo: t.tipo ?? null,
      status_jira: STATUS_PAINEL.includes(t.status as 'aberto') ? null : t.status,
      resolucao: t.resolucao ?? null,
      organizacoes: JSON.stringify(organizacoesDoTicket(t)),
      empresa_origem: v.origem,
    });
    vinculos.push({ chave: t.chave, vinculos: links });
    if (v.empresa_id) {
      empresas.add(v.empresa_id);
      if (v.usuario_id) usuarios.add(v.usuario_id);
      if (area === 'suporte') {
        const par = {
          empresa_id: v.empresa_id,
          usuario_id: v.usuario_id ?? SEM_VINCULO,
          dia: diaLocal(new Date(t.criado_em), fuso),
        };
        pares.set(`${par.empresa_id}|${par.usuario_id}|${par.dia}`, par);
      }
    } else if (area === 'suporte') {
      supSemEmpresa.push(t);
    }
  }
  return {
    tickets,
    vinculos,
    rejeitados,
    supSemEmpresa,
    pares: [...pares.values()],
    usuarios: [...usuarios],
    empresas: [...empresas],
  };
}
