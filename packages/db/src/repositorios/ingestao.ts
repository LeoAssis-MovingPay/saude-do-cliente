import { type Kysely, type Transaction, sql } from 'kysely';
import type { Banco } from '../conexao';
import type { DB } from '../tipos';

type Exec = Kysely<DB> | Transaction<DB>;

/** Tamanho de cada insert em lote. Grande o bastante para vazão, pequeno para não estourar parâmetros/memória. */
const TAMANHO_BLOCO = 5000;

function* blocos<T>(itens: T[], tamanho = TAMANHO_BLOCO): Generator<T[]> {
  for (let i = 0; i < itens.length; i += tamanho) yield itens.slice(i, i + tamanho);
}

export async function loteJaRecebido(db: Banco, loteId: string): Promise<unknown | null> {
  const l = await db
    .selectFrom('lotes_ingestao')
    .select('resumo')
    .where('lote_id', '=', loteId)
    .executeTakeFirst();
  return l?.resumo ?? null;
}

export async function registrarLote(db: Exec, loteId: string, fonte: 'whatsapp' | 'jira', resumo: unknown) {
  await db
    .insertInto('lotes_ingestao')
    .values({ lote_id: loteId, fonte, resumo: JSON.stringify(resumo) })
    .onConflict((oc) => oc.column('lote_id').doNothing())
    .execute();
}

export interface LinhaMensagem {
  msg_id: string;
  enviada_em: string;
  conversa_id: string;
  atendimento_ref: string;
  telefone: string;
  lado: 'cliente' | 'suporte';
  usuario_id: string | null;
  empresa_id: string | null;
  responde_a: string | null;
}

/**
 * Insere mensagens em lote via `unnest` (uma única ida ao banco por bloco).
 * Idempotente pela chave (msg_id, enviada_em). Devolve quantas eram novas.
 */
export async function inserirMensagens(db: Exec, linhas: LinhaMensagem[]): Promise<number> {
  let novas = 0;
  for (const b of blocos(linhas)) {
    const col = <K extends keyof LinhaMensagem>(k: K) => b.map((l) => l[k]);
    const r = await sql<{ msg_id: string }>`
      INSERT INTO mensagens (msg_id, enviada_em, conversa_id, atendimento_ref, telefone, lado, usuario_id, empresa_id, responde_a)
      SELECT * FROM unnest(
        ${col('msg_id')}::text[], ${col('enviada_em')}::timestamptz[], ${col('conversa_id')}::text[],
        ${col('atendimento_ref')}::text[], ${col('telefone')}::text[], ${col('lado')}::text[],
        ${col('usuario_id')}::text[], ${col('empresa_id')}::text[], ${col('responde_a')}::text[]
      )
      ON CONFLICT DO NOTHING
      RETURNING msg_id`.execute(db);
    novas += r.rows.length;
  }
  return novas;
}

export interface LinhaAtendimento {
  atendimento_ref: string;
  conversa_id: string;
  chatwoot_conversation_id: number | null;
  empresa_id: string | null;
  motivo: string;
  motivo_confianca: number | null;
  motivo_origem: 'palavra_chave' | 'bot' | 'manual';
  resumo: string | null;
  status: 'aberto' | 'resolvido';
}

/** Prioridade da origem do motivo: manual > bot > palavra_chave. */
const RANK_ORIGEM = sql`CASE excluded.motivo_origem WHEN 'manual' THEN 3 WHEN 'bot' THEN 2 ELSE 1 END`;
const RANK_ATUAL = sql`CASE atendimentos.motivo_origem WHEN 'manual' THEN 3 WHEN 'bot' THEN 2 ELSE 1 END`;
/**
 * O motivo novo vale quando vem de origem mais forte; da mesma origem, só se a confiança não for menor
 * (sem confiança informada conta como 1: uma pessoa corrigindo à mão sempre vale).
 */
const MOTIVO_VENCE = sql`(${RANK_ORIGEM} > ${RANK_ATUAL} OR (${RANK_ORIGEM} = ${RANK_ATUAL}
  AND coalesce(excluded.motivo_confianca, 1) >= coalesce(atendimentos.motivo_confianca, 0)))`;

/**
 * Cria ou atualiza atendimentos (status e resumo podem mudar entre lotes; o motivo segue a prioridade de
 * origem). Tempos são calculados depois.
 */
export async function upsertAtendimentos(db: Exec, linhas: LinhaAtendimento[]): Promise<void> {
  for (const b of blocos(linhas, 2000)) {
    await db
      .insertInto('atendimentos')
      .values(b)
      .onConflict((oc) =>
        oc.column('atendimento_ref').doUpdateSet((eb) => ({
          motivo: sql`CASE WHEN ${MOTIVO_VENCE} THEN excluded.motivo ELSE atendimentos.motivo END`,
          motivo_confianca: sql`CASE WHEN ${MOTIVO_VENCE} THEN excluded.motivo_confianca ELSE atendimentos.motivo_confianca END`,
          motivo_origem: sql`CASE WHEN ${MOTIVO_VENCE} THEN excluded.motivo_origem ELSE atendimentos.motivo_origem END`,
          resumo: eb.fn.coalesce('excluded.resumo', 'atendimentos.resumo'),
          status: eb.ref('excluded.status'),
          chatwoot_conversation_id: eb.fn.coalesce(
            'excluded.chatwoot_conversation_id',
            'atendimentos.chatwoot_conversation_id',
          ),
          empresa_id: eb.fn.coalesce('excluded.empresa_id', 'atendimentos.empresa_id'),
          atualizado_em: sql`now()`,
        })),
      )
      .execute();
  }
}

/** Todas as mensagens conhecidas dos atendimentos informados, para recalcular a 1ª resposta. */
export async function mensagensDosAtendimentos(db: Exec, refs: string[]) {
  if (refs.length === 0) return [];
  return db
    .selectFrom('mensagens')
    .select(['atendimento_ref', 'msg_id', 'telefone', 'lado', 'enviada_em', 'usuario_id', 'empresa_id'])
    .where('atendimento_ref', 'in', refs)
    .execute();
}

export interface TemposCalculados {
  atendimento_ref: string;
  usuario_id: string | null;
  inicio_em: Date | null;
  primeira_resposta_em: Date | null;
  primeira_resposta_seg: number | null;
  mensagens_cliente: number;
}

export async function atualizarTemposAtendimentos(db: Exec, tempos: TemposCalculados[]): Promise<void> {
  for (const b of blocos(tempos, 2000)) {
    const col = <K extends keyof TemposCalculados>(k: K) => b.map((t) => t[k]);
    const iso = (v: Date | null) => (v ? v.toISOString() : null);
    await sql`
      UPDATE atendimentos a SET
        usuario_id = coalesce(t.usuario_id, a.usuario_id),
        inicio_em = t.inicio_em,
        primeira_resposta_em = t.primeira_resposta_em,
        primeira_resposta_seg = t.primeira_resposta_seg,
        mensagens_cliente = t.mensagens_cliente,
        atualizado_em = now()
      FROM unnest(
        ${col('atendimento_ref')}::text[], ${col('usuario_id')}::text[],
        ${b.map((t) => iso(t.inicio_em))}::timestamptz[], ${b.map((t) => iso(t.primeira_resposta_em))}::timestamptz[],
        ${col('primeira_resposta_seg')}::int[], ${col('mensagens_cliente')}::int[]
      ) AS t(atendimento_ref, usuario_id, inicio_em, primeira_resposta_em, primeira_resposta_seg, mensagens_cliente)
      WHERE a.atendimento_ref = t.atendimento_ref`.execute(db);
  }
}

export interface LinhaTicket {
  chave: string;
  empresa_id: string | null;
  usuario_id: string | null;
  resumo: string | null;
  prioridade: 'critica' | 'alta' | 'media' | 'baixa';
  status: 'aberto' | 'aguardando_cliente' | 'resolvido' | 'cancelado';
  criado_em: string;
  primeira_resposta_em: string | null;
  resolvido_em: string | null;
  reaberturas: number;
  dsmm_vinculados: string[];
  motivo: string | null;
  area: 'suporte' | 'dev';
  natureza: 'suporte' | 'bug' | 'pedido' | 'outro';
  tipo: string | null;
  status_jira: string | null;
  resolucao: string | null;
  organizacoes: string;
  empresa_origem: string | null;
}

/** Cria ou atualiza tickets pela chave. Devolve quantos eram novos e quantos foram atualizados. */
export async function upsertTickets(
  db: Exec,
  linhas: LinhaTicket[],
): Promise<{ novos: number; atualizados: number }> {
  let novos = 0;
  let atualizados = 0;
  for (const b of blocos(linhas, 2000)) {
    const r = await db
      .insertInto('tickets')
      .values(b)
      .onConflict((oc) =>
        oc.column('chave').doUpdateSet((eb) => ({
          empresa_id: eb.fn.coalesce('excluded.empresa_id', 'tickets.empresa_id'),
          usuario_id: eb.fn.coalesce('excluded.usuario_id', 'tickets.usuario_id'),
          resumo: eb.ref('excluded.resumo'),
          prioridade: eb.ref('excluded.prioridade'),
          status: eb.ref('excluded.status'),
          primeira_resposta_em: eb.ref('excluded.primeira_resposta_em'),
          resolvido_em: eb.ref('excluded.resolvido_em'),
          reaberturas: eb.ref('excluded.reaberturas'),
          dsmm_vinculados: eb.ref('excluded.dsmm_vinculados'),
          motivo: eb.fn.coalesce('excluded.motivo', 'tickets.motivo'),
          area: eb.ref('excluded.area'),
          natureza: eb.ref('excluded.natureza'),
          tipo: eb.fn.coalesce('excluded.tipo', 'tickets.tipo'),
          status_jira: eb.fn.coalesce('excluded.status_jira', 'tickets.status_jira'),
          resolucao: eb.ref('excluded.resolucao'),
          organizacoes: eb.ref('excluded.organizacoes'),
          // empresa escolhida à mão na tela não é desfeita por um lote sem empresa
          empresa_origem: sql`CASE WHEN excluded.empresa_id IS NULL THEN tickets.empresa_origem ELSE excluded.empresa_origem END`,
          atualizado_em: sql`now()`,
        })),
      )
      .returning(sql<boolean>`(xmax = 0)`.as('novo'))
      .execute();
    for (const l of r) l.novo ? novos++ : atualizados++;
  }
  return { novos, atualizados };
}
