import type { LoteJira, LoteWhatsapp } from '@saude/contracts';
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

export type ResolvedorJira = (s: { jira_account_id?: string; email?: string; organizacao?: string }) => {
  usuario_id: string | null;
  empresa_id: string | null;
};

export function mapearJira(lote: LoteJira, resolver: ResolvedorJira, motivos: Set<string>, fuso: string) {
  const tickets: LinhaTicket[] = [];
  const rejeitados: { chave: string; erro: string }[] = [];
  const pares = new Map<string, ParMetrica>();
  const usuarios = new Set<string>();
  const empresas = new Set<string>();

  for (const t of lote.tickets) {
    if (t.motivo && !motivos.has(t.motivo)) {
      rejeitados.push({ chave: t.chave, erro: `motivo_desconhecido: ${t.motivo}` });
      continue;
    }
    const v = resolver({ ...t.solicitante, organizacao: t.organizacao });
    tickets.push({
      chave: t.chave,
      empresa_id: v.empresa_id,
      usuario_id: v.usuario_id,
      resumo: t.resumo ?? null,
      prioridade: t.prioridade,
      status: t.status,
      criado_em: t.criado_em,
      primeira_resposta_em: t.primeira_resposta_em ?? null,
      resolvido_em: t.resolvido_em ?? null,
      reaberturas: t.reaberturas,
      dsmm_vinculados: t.dsmm_vinculados,
      motivo: t.motivo ?? null,
    });
    if (v.empresa_id) {
      empresas.add(v.empresa_id);
      if (v.usuario_id) usuarios.add(v.usuario_id);
      const par = {
        empresa_id: v.empresa_id,
        usuario_id: v.usuario_id ?? SEM_VINCULO,
        dia: diaLocal(new Date(t.criado_em), fuso),
      };
      pares.set(`${par.empresa_id}|${par.usuario_id}|${par.dia}`, par);
    } else {
      rejeitados.push({ chave: t.chave, erro: 'solicitante_sem_vinculo: gravado sem empresa' });
    }
  }
  return {
    tickets,
    rejeitados,
    pares: [...pares.values()],
    usuarios: [...usuarios],
    empresas: [...empresas],
  };
}
