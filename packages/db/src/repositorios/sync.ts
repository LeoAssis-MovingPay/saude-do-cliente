import { sql } from 'kysely';
import type { Banco } from '../conexao';
import type { GatilhoSync, StatusSync } from '../tipos';

/** Registra o começo de uma execução (uma fonte num ciclo). */
export async function iniciarExecucao(
  db: Banco,
  e: { ciclo_id: string; fonte: string; gatilho: GatilhoSync; simulado: boolean },
) {
  const r = await db
    .insertInto('sync_execucoes')
    .values({ ...e, contagens: JSON.stringify({}) })
    .returning('id')
    .executeTakeFirstOrThrow();
  return r.id;
}

export async function finalizarExecucao(
  db: Banco,
  id: string,
  f: {
    status: Exclude<StatusSync, 'rodando'>;
    contagens?: Record<string, unknown>;
    pares_afetados?: number;
    erro?: string | null;
  },
) {
  await db
    .updateTable('sync_execucoes')
    .set({
      status: f.status,
      finalizado_em: new Date(),
      contagens: JSON.stringify(f.contagens ?? {}),
      pares_afetados: f.pares_afetados ?? 0,
      erro: f.erro ?? null,
    })
    .where('id', '=', id)
    .execute();
}

/** Quem não conseguiu o lock da fonte (outra execução em andamento) registra "pulado" e sai. */
export async function registrarPulado(
  db: Banco,
  e: { ciclo_id: string; fonte: string; gatilho: GatilhoSync; simulado: boolean },
  motivo: string,
) {
  await db
    .insertInto('sync_execucoes')
    .values({
      ...e,
      status: 'pulado',
      finalizado_em: new Date(),
      contagens: JSON.stringify({}),
      erro: motivo,
    })
    .execute();
}

/** Vigia: execução "rodando" há mais de `minutos` (worker caiu, travou) fecha como erro. */
export async function fecharTravadas(db: Banco, minutos: number): Promise<number> {
  const r = await sql<{ id: string }>`
    UPDATE sync_execucoes
       SET status = 'erro', finalizado_em = now(), erro = ${`sem resposta há mais de ${minutos} min (vigia)`}
     WHERE status = 'rodando' AND iniciado_em < now() - make_interval(mins => ${minutos})
    RETURNING id`.execute(db);
  return r.rows.length;
}

export async function lerCursor(db: Banco, fonte: string): Promise<Record<string, unknown> | null> {
  const r = await db
    .selectFrom('sync_cursores')
    .select('cursor')
    .where('fonte', '=', fonte)
    .executeTakeFirst();
  return (r?.cursor as Record<string, unknown> | undefined) ?? null;
}

export async function gravarCursor(db: Banco, fonte: string, cursor: Record<string, unknown>) {
  await db
    .insertInto('sync_cursores')
    .values({ fonte, cursor: JSON.stringify(cursor) })
    .onConflict((oc) =>
      oc.column('fonte').doUpdateSet({ cursor: JSON.stringify(cursor), atualizado_em: new Date() }),
    )
    .execute();
}

/** Telefones do suporte vindos da configuração entram na equipe interna (não apaga os cadastrados à mão). */
export async function garantirEquipeInterna(db: Banco, telefones: string[], origem = 'config') {
  if (telefones.length === 0) return;
  await db
    .insertInto('equipe_interna')
    .values(telefones.map((telefone) => ({ telefone, origem })))
    .onConflict((oc) => oc.column('telefone').doNothing())
    .execute();
}

/** Para a tela/rota de status: última execução e cursor por fonte, pendências abertas por tipo. Sem dados de cliente. */
export async function resumoStatus(db: Banco, fontes: string[]) {
  const [ultimas, cursores, pendencias, rodando] = await Promise.all([
    sql<{
      fonte: string;
      id: string;
      ciclo_id: string;
      gatilho: string;
      simulado: boolean;
      status: string;
      iniciado_em: Date;
      finalizado_em: Date | null;
      contagens: Record<string, unknown>;
      pares_afetados: number;
      erro: string | null;
    }>`
      SELECT DISTINCT ON (fonte) fonte, id, ciclo_id, gatilho, simulado, status, iniciado_em, finalizado_em,
             contagens, pares_afetados, erro
        FROM sync_execucoes
       ORDER BY fonte, iniciado_em DESC`.execute(db),
    db.selectFrom('sync_cursores').select(['fonte', 'cursor', 'atualizado_em']).execute(),
    db
      .selectFrom('pendencias_cadastro')
      .select(['tipo', sql<number>`count(*)::int`.as('n')])
      .where('status', '=', 'aberta')
      .groupBy('tipo')
      .execute(),
    db
      .selectFrom('sync_execucoes')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('status', '=', 'rodando')
      .executeTakeFirst(),
  ]);
  const ultima = new Map(ultimas.rows.map((u) => [u.fonte, u]));
  const cursor = new Map(cursores.map((c) => [c.fonte, c]));
  return {
    fontes: [...new Set([...fontes, '_ciclo'])].map((f) => ({
      fonte: f,
      ultima_execucao: ultima.get(f) ?? null,
      cursor: cursor.get(f)?.cursor ?? null,
      cursor_atualizado_em: cursor.get(f)?.atualizado_em ?? null,
    })),
    pendencias_por_tipo: Object.fromEntries(pendencias.map((p) => [p.tipo, p.n])) as Record<string, number>,
    execucoes_rodando: rodando?.n ?? 0,
  };
}

export function listarExecucoes(db: Banco, limite: number) {
  return db.selectFrom('sync_execucoes').selectAll().orderBy('iniciado_em', 'desc').limit(limite).execute();
}

// ---------- Saúde de cada fonte (tela Logs → botão da fonte) ----------

export type FonteSaude = 'whatsapp' | 'jira' | 'tpv' | 'sync';

const num = (campo: string) => sql<number>`coalesce((resumo->>${campo})::int, 0)`;
const tamanho = (campo: string) =>
  sql<number>`coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(resumo->${campo}) = 'array' THEN resumo->${campo} END), 0)`;

/**
 * Tudo o que mostra se uma fonte está saudável: últimos lotes (o que entrou, duplicou e foi rejeitado),
 * totais de 24 h e 7 dias, os rejeitados recentes com o erro e o que está parado há mais de `dias`
 * (tickets abertos que o Jira não atualiza, atendimentos abertos sem mensagem nova).
 */
export async function saudeFonte(db: Banco, fonte: FonteSaude, dias: number) {
  const limiteParado = sql<Date>`now() - make_interval(days => ${dias})`;
  const logsDaFonte = db
    .selectFrom('logs')
    .select(['id', 'nivel', 'origem', 'mensagem', 'ocorrido_em', 'enviado_por'])
    .where('origem', 'ilike', `%${fonte === 'sync' ? 'sync' : fonte}%`)
    .orderBy('id', 'desc')
    .limit(20)
    .execute();

  if (fonte === 'whatsapp' || fonte === 'jira') {
    const [lotes, totais, rejeitados, parados, totalParados, ultimosLogs] = await Promise.all([
      db
        .selectFrom('lotes_ingestao')
        .select([
          'lote_id',
          'recebido_em',
          sql<boolean>`coalesce((resumo->>'simulado')::boolean, false)`.as('simulado'),
          num('aceitos').as('aceitos'),
          num('duplicados').as('duplicados'),
          tamanho('rejeitados').as('rejeitados'),
          tamanho('telefones_sem_vinculo').as('sem_vinculo'),
          num('sup').as('sup'),
          num('dsmm').as('dsmm'),
          sql<number>`coalesce((resumo->>'com_empresa')::int, 0)`.as('com_empresa'),
        ])
        .where('fonte', '=', fonte)
        .orderBy('recebido_em', 'desc')
        .limit(30)
        .execute(),
      sql<{ periodo: string; lotes: number; aceitos: number; duplicados: number; rejeitados: number }>`
        SELECT p.periodo, count(l.*)::int AS lotes,
               coalesce(sum((l.resumo->>'aceitos')::int), 0)::int AS aceitos,
               coalesce(sum((l.resumo->>'duplicados')::int), 0)::int AS duplicados,
               coalesce(sum(jsonb_array_length(coalesce(l.resumo->'rejeitados', '[]'::jsonb))), 0)::int AS rejeitados
          FROM (VALUES ('24h', interval '24 hours'), ('7d', interval '7 days')) AS p(periodo, janela)
          LEFT JOIN lotes_ingestao l ON l.fonte = ${fonte} AND l.recebido_em > now() - p.janela
         GROUP BY p.periodo`.execute(db),
      sql<{ lote_id: string; recebido_em: Date; chave: string; erro: string }>`
        SELECT l.lote_id, l.recebido_em, r->>'chave' AS chave, r->>'erro' AS erro
          FROM lotes_ingestao l, jsonb_array_elements(coalesce(l.resumo->'rejeitados', '[]'::jsonb)) r
         WHERE l.fonte = ${fonte} AND l.recebido_em > now() - interval '7 days'
         ORDER BY l.recebido_em DESC
         LIMIT 100`.execute(db),
      fonte === 'jira'
        ? db
            .selectFrom('tickets as t')
            .leftJoin('empresas as e', 'e.id', 't.empresa_id')
            .select([
              't.chave as id',
              't.resumo as titulo',
              't.area',
              't.prioridade',
              sql<string>`coalesce(t.status_jira, t.status)`.as('status'),
              't.criado_em',
              't.atualizado_em',
              'e.id as empresa_id',
              'e.nome as empresa_nome',
            ])
            .where('t.status', 'in', ['aberto', 'aguardando_cliente'])
            .where('t.atualizado_em', '<', limiteParado)
            .orderBy('t.atualizado_em')
            .limit(200)
            .execute()
        : db
            .selectFrom('atendimentos as a')
            .leftJoin('empresas as e', 'e.id', 'a.empresa_id')
            .select([
              'a.atendimento_ref as id',
              sql<string | null>`a.resumo`.as('titulo'),
              sql<string>`'whatsapp'`.as('area'),
              sql<string | null>`null`.as('prioridade'),
              'a.status',
              'a.inicio_em as criado_em',
              'a.atualizado_em',
              'e.id as empresa_id',
              'e.nome as empresa_nome',
            ])
            .where('a.status', '=', 'aberto')
            .where('a.canal', '=', 'whatsapp')
            .where('a.atualizado_em', '<', limiteParado)
            .orderBy('a.atualizado_em')
            .limit(200)
            .execute(),
      fonte === 'jira'
        ? db
            .selectFrom('tickets')
            .select(sql<number>`count(*)::int`.as('n'))
            .where('status', 'in', ['aberto', 'aguardando_cliente'])
            .where('atualizado_em', '<', limiteParado)
            .executeTakeFirstOrThrow()
        : db
            .selectFrom('atendimentos')
            .select(sql<number>`count(*)::int`.as('n'))
            .where('status', '=', 'aberto')
            .where('canal', '=', 'whatsapp')
            .where('atualizado_em', '<', limiteParado)
            .executeTakeFirstOrThrow(),
      logsDaFonte,
    ]);
    return {
      fonte,
      dias,
      lotes,
      totais: Object.fromEntries(totais.rows.map((t) => [t.periodo, t])),
      rejeitados: rejeitados.rows,
      parados,
      parados_total: totalParados.n,
      logs: ultimosLogs,
    };
  }

  if (fonte === 'tpv') {
    const [meses, ultimosLogs] = await Promise.all([
      sql<{ mes: string; empresas: number; total_centavos: number; atualizado_em: Date }>`
        SELECT to_char(mes, 'YYYY-MM') AS mes, count(*)::int AS empresas,
               sum(valor_centavos)::bigint AS total_centavos, max(atualizado_em) AS atualizado_em
          FROM tpv_mensal GROUP BY mes ORDER BY mes DESC LIMIT 12`.execute(db),
      logsDaFonte,
    ]);
    return {
      fonte,
      dias,
      meses: meses.rows.map((m) => ({ ...m, total_centavos: Number(m.total_centavos) })),
      logs: ultimosLogs,
    };
  }

  const [execucoes, ultimosLogs] = await Promise.all([listarExecucoes(db, 30), logsDaFonte]);
  return { fonte, dias, execucoes, logs: ultimosLogs };
}
