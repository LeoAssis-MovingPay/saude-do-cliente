import { mesmaPessoa } from '@saude/contracts';
import { sql } from 'kysely';
import type { Banco } from '../conexao';

export interface IndicadoresUsuario {
  msgs_7d: number;
  msgs_30d: number;
  /** Média semanal nas 12 semanas antes destes 7 dias. */
  msgs_media_semana: number | null;
  /** Parte das mensagens da empresa nos últimos 30 dias que é desta pessoa, em %. */
  parte_empresa_pct: number | null;
  resposta_seg: number | null;
  resposta_empresa_seg: number | null;
  atendimentos_30d: number;
  sup_abertos: number;
  sup_total: number;
  atritos_ativos: number;
  elogios_60d: number;
  /** Último dia em que a pessoa escreveu, YYYY-MM-DD. */
  ultimo_contato: string | null;
}

export async function indicadores(db: Banco, id: string, empresaId: string): Promise<IndicadoresUsuario> {
  const r = await sql<IndicadoresUsuario>`
    WITH m AS (
      SELECT usuario_id, dia, mensagens_cliente AS n, atendimentos, soma_primeira_resposta_seg AS soma,
             n_primeira_resposta AS n_resp
        FROM metricas_diarias WHERE empresa_id = ${empresaId} AND dia > current_date - 91
    ), dela AS (SELECT * FROM m WHERE usuario_id = ${id})
    SELECT
      (SELECT coalesce(sum(n), 0)::int FROM dela WHERE dia > current_date - 7) AS msgs_7d,
      (SELECT coalesce(sum(n), 0)::int FROM dela WHERE dia > current_date - 30) AS msgs_30d,
      (SELECT round(sum(n)::numeric / 12, 1)::float FROM dela WHERE dia <= current_date - 7
        HAVING count(*) > 0) AS msgs_media_semana,
      (SELECT round(100.0 * sum(n) FILTER (WHERE usuario_id = ${id}) / nullif(sum(n), 0))::int
         FROM m WHERE dia > current_date - 30) AS parte_empresa_pct,
      (SELECT (sum(soma) / nullif(sum(n_resp), 0))::int FROM dela WHERE dia > current_date - 30) AS resposta_seg,
      (SELECT (sum(soma) / nullif(sum(n_resp), 0))::int FROM m WHERE dia > current_date - 30) AS resposta_empresa_seg,
      (SELECT coalesce(sum(atendimentos), 0)::int FROM dela WHERE dia > current_date - 30) AS atendimentos_30d,
      (SELECT count(*)::int FROM tickets WHERE usuario_id = ${id} AND area = 'suporte'
        AND status IN ('aberto', 'aguardando_cliente')) AS sup_abertos,
      (SELECT count(*)::int FROM tickets WHERE usuario_id = ${id} AND area = 'suporte') AS sup_total,
      (SELECT count(*)::int FROM atritos WHERE usuario_id = ${id} AND resolvido_em IS NULL
        AND ocorrido_em > now() - interval '180 days') AS atritos_ativos,
      (SELECT count(*)::int FROM elogios WHERE usuario_id = ${id} AND tipo = 'elogio'
        AND ocorrido_em > now() - interval '60 days') AS elogios_60d,
      (SELECT max(dia)::text FROM metricas_diarias WHERE empresa_id = ${empresaId} AND usuario_id = ${id}
        AND mensagens_cliente > 0) AS ultimo_contato`.execute(db);
  return r.rows[0] as IndicadoresUsuario;
}

/** Mensagens por semana (12 semanas) e os motivos de contato dos últimos 90 dias. */
export async function contatos(db: Banco, id: string, empresaId: string) {
  const [semanas, motivos] = await Promise.all([
    sql<{ semana: string; mensagens: number; tickets: number }>`
      SELECT g.semana::date::text AS semana, coalesce(sum(m.mensagens_cliente), 0)::int AS mensagens,
             coalesce(sum(m.tickets_criados), 0)::int AS tickets
        FROM generate_series(date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()),
                             interval '1 week') AS g(semana)
        LEFT JOIN metricas_diarias m ON m.empresa_id = ${empresaId} AND m.usuario_id = ${id}
             AND m.dia >= g.semana::date AND m.dia < g.semana::date + 7
       GROUP BY 1 ORDER BY 1`.execute(db),
    sql<{ codigo: string; nome: string; vezes: number }>`
      SELECT x.key AS codigo, coalesce(max(mo.descricao), x.key) AS nome, sum(x.value::int)::int AS vezes
        FROM metricas_diarias m CROSS JOIN LATERAL jsonb_each_text(m.motivos) x
        LEFT JOIN motivos mo ON mo.codigo = x.key
       WHERE m.empresa_id = ${empresaId} AND m.usuario_id = ${id} AND m.dia > current_date - 90
       GROUP BY x.key ORDER BY 3 DESC LIMIT 8`.execute(db),
  ]);
  return { semanas: semanas.rows, motivos: motivos.rows };
}

export function atendimentos(db: Banco, id: string, limite = 20) {
  return db
    .selectFrom('atendimentos as a')
    .leftJoin('motivos as m', 'm.codigo', 'a.motivo')
    .select([
      'a.atendimento_ref',
      'a.canal',
      'a.motivo',
      'm.descricao as motivo_nome',
      'a.resumo',
      'a.status',
      'a.inicio_em',
      'a.primeira_resposta_seg',
      'a.mensagens_cliente',
    ])
    .where('a.usuario_id', '=', id)
    .orderBy('a.inicio_em', 'desc')
    .limit(limite)
    .execute();
}

export function tickets(db: Banco, id: string, limite = 50) {
  return db
    .selectFrom('tickets')
    .select([
      'chave',
      'resumo',
      'area',
      'prioridade',
      'status',
      'status_jira',
      'criado_em',
      'resolvido_em',
      'dsmm_vinculados',
    ])
    .where('usuario_id', '=', id)
    .orderBy(sql`(status in ('aberto', 'aguardando_cliente')) desc`)
    .orderBy('criado_em', 'desc')
    .limit(limite)
    .execute();
}

export function atritos(db: Banco, id: string) {
  return db
    .selectFrom('atritos')
    .selectAll()
    .where('usuario_id', '=', id)
    .orderBy('ocorrido_em', 'desc')
    .limit(50)
    .execute();
}

/**
 * Demandas da empresa (abertas, ou fechadas há até 90 dias) e como esta pessoa entra em cada uma. A demanda guarda só o
 * nome de quem pediu, então a ligação sai do nome, da conversa privada com ela ou do ticket dela.
 */
export async function demandas(db: Banco, u: { id: string; nome: string; empresa_id: string }) {
  const [linhas, colegas, conversas] = await Promise.all([
    db
      .selectFrom('demandas as d')
      .leftJoin('contas as c', 'c.id', 'd.dono_id')
      .leftJoin('tickets as t', 't.chave', 'd.ticket_chave')
      .select([
        'd.id',
        'd.titulo',
        'd.status',
        'd.prioridade',
        'd.origem',
        'd.solicitante',
        'd.criado_em',
        'd.concluida_em',
        'd.dsmm_chave',
        'd.ticket_chave',
        'd.conversa_ref',
        'c.nome as dono_nome',
        't.usuario_id as ticket_usuario',
        sql<string | null>`d.contexto->>'resumo'`.as('resumo'),
        sql<(string | null)[] | null>`(select array_agg(distinct x->>'autor')
          from jsonb_array_elements(case when jsonb_typeof(d.contexto->'trechos') = 'array'
            then d.contexto->'trechos' else '[]'::jsonb end) x where x->>'lado' = 'cliente')`.as('autores'),
      ])
      .where('d.empresa_id', '=', u.empresa_id)
      .where('d.status', '<>', 'descartada')
      .where((eb) =>
        eb.or([
          eb('d.status', '<>', 'concluida'),
          eb('d.concluida_em', '>', sql<Date>`now() - interval '90 days'`),
        ]),
      )
      .orderBy(sql`(d.status = 'concluida')`)
      .orderBy('d.criado_em', 'desc')
      .limit(300)
      .execute(),
    db
      .selectFrom('usuarios')
      .select('nome')
      .where('empresa_id', '=', u.empresa_id)
      .where('ativo', '=', true)
      .where('id', '<>', u.id)
      .execute(),
    // conversa em que só esta pessoa fala do lado do cliente
    sql<{ ref: string }>`
      SELECT chatwoot_conversation_id::text AS ref FROM atendimentos
       WHERE empresa_id = ${u.empresa_id} AND chatwoot_conversation_id IS NOT NULL
       GROUP BY 1 HAVING bool_and(usuario_id IS NOT DISTINCT FROM ${u.id})`.execute(db),
  ]);
  const outros = colegas.map((c) => c.nome);
  const privadas = new Set(conversas.rows.map((c) => c.ref));
  const eh = (nome: string | null) => mesmaPessoa(nome, u.nome, outros);
  return linhas.map(({ autores, ticket_usuario, conversa_ref, ...d }) => ({
    ...d,
    vinculo: eh(d.solicitante)
      ? ('pediu' as const)
      : ticket_usuario === u.id
        ? ('ticket' as const)
        : conversa_ref && privadas.has(conversa_ref)
          ? ('conversa' as const)
          : autores?.some(eh)
            ? ('participou' as const)
            : null,
  }));
}
