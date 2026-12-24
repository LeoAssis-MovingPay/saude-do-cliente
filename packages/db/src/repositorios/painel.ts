import { sql } from 'kysely';
import type { Banco } from '../conexao';

/** Lista de empresas com a saúde atual, para a tela Empresas e a visão geral. */
export async function listarEmpresasComSaude(
  db: Banco,
  filtros: { busca?: string; faixa?: string; limite?: number; ocultas?: boolean; internas?: boolean },
) {
  return (
    db
      .selectFrom('empresas as e')
      .leftJoin('saude_atual as s', (j) =>
        j.onRef('s.entidade_id', '=', 'e.id').on('s.entidade_tipo', '=', 'empresa'),
      )
      .select([
        'e.id',
        'e.nome',
        'e.responsavel',
        'e.oculta_em',
        'e.oculta_por',
        'e.oculta_motivo',
        'e.interna',
        's.score',
        's.faixa',
        's.tendencia_7d',
        's.calculado_em',
        (eb) =>
          eb
            .selectFrom('usuarios as u')
            .select(sql<number>`count(*)::int`.as('n'))
            .whereRef('u.empresa_id', '=', 'e.id')
            .where('u.ativo', '=', true)
            .as('usuarios'),
        // prévia do card: mensagens 7d, SUP abertos, 1ª resposta 30d, motivo principal e 8 semanas de score
        sql<number>`(SELECT coalesce(sum(m.mensagens_cliente), 0)::int FROM metricas_diarias m
                    WHERE m.empresa_id = e.id AND m.dia > current_date - 7)`.as('msgs_7d'),
        sql<number>`(SELECT count(*)::int FROM tickets t
                    WHERE t.empresa_id = e.id AND t.area = 'suporte'
                      AND t.status IN ('aberto', 'aguardando_cliente'))`.as('tickets_abertos'),
        sql<
          number | null
        >`(SELECT (sum(m.soma_primeira_resposta_seg) / nullif(sum(m.n_primeira_resposta), 0))::int
                           FROM metricas_diarias m
                          WHERE m.empresa_id = e.id AND m.dia > current_date - 30)`.as(
          'primeira_resposta_seg',
        ),
        sql<string | null>`s.contexto->>'motivoPrincipal'`.as('motivo_principal'),
        sql<(number | null)[]>`(SELECT array_agg(w.score ORDER BY w.semana)
                               FROM (SELECT g.semana,
                                            (SELECT sn.score FROM saude_snapshots sn
                                              WHERE sn.entidade_tipo = 'empresa' AND sn.entidade_id = e.id
                                                AND sn.calculado_em < g.semana + interval '7 days'
                                                AND sn.calculado_em >= g.semana
                                              ORDER BY sn.calculado_em DESC LIMIT 1) AS score
                                       FROM generate_series(date_trunc('week', now()) - interval '7 weeks',
                                                            date_trunc('week', now()), interval '1 week') AS g(semana)) w)`.as(
          'semanas',
        ),
      ])
      .where('e.ativo', '=', true)
      // cada aba de Empresas mostra o seu grupo: normais, ocultas ou internas
      .$if(!!filtros.internas, (q) => q.where('e.interna', '=', true))
      .$if(!filtros.internas, (q) =>
        q.where('e.interna', '=', false).where('e.oculta', '=', !!filtros.ocultas),
      )
      .$if(!!filtros.busca, (q) =>
        q.where((eb) =>
          eb.or([
            eb('e.nome', 'ilike', `%${filtros.busca}%`),
            eb('e.responsavel', 'ilike', `%${filtros.busca}%`),
          ]),
        ),
      )
      .$if(filtros.faixa === 'sem_dados', (q) => q.where('s.score', 'is', null))
      .$if(!!filtros.faixa && filtros.faixa !== 'sem_dados', (q) =>
        q.where('s.faixa', '=', filtros.faixa as string),
      )
      .orderBy(sql`s.score ASC NULLS LAST`)
      .orderBy('e.nome')
      .limit(filtros.limite ?? 200)
      .execute()
  );
}

export async function obterEmpresa(db: Banco, id: string) {
  return db.selectFrom('empresas').selectAll().where('id', '=', id).executeTakeFirst();
}

export async function usuariosDaEmpresa(db: Banco, empresaId: string) {
  return db
    .selectFrom('usuarios as u')
    .leftJoin('saude_atual as s', (j) =>
      j.onRef('s.entidade_id', '=', 'u.id').on('s.entidade_tipo', '=', 'usuario'),
    )
    .select([
      'u.id',
      'u.empresa_id',
      'u.nome',
      'u.area',
      'u.telefone',
      'u.email',
      'u.jira_account_id',
      'u.chatwoot_contact_id',
      'u.ativo',
      'u.interno',
      's.score',
      's.faixa',
      's.tendencia_7d',
    ])
    .where('u.empresa_id', '=', empresaId)
    .where('u.ativo', '=', true)
    .orderBy(sql`s.score ASC NULLS LAST`)
    .execute();
}

export async function obterUsuario(db: Banco, id: string) {
  return db
    .selectFrom('usuarios as u')
    .innerJoin('empresas as e', 'e.id', 'u.empresa_id')
    .select([
      'u.id',
      'u.nome',
      'u.area',
      'u.telefone',
      'u.email',
      'u.jira_account_id',
      'u.chatwoot_contact_id',
      'u.empresa_id',
      'u.ativo',
      'u.interno',
      'e.nome as empresa_nome',
      'e.responsavel',
    ])
    .where('u.id', '=', id)
    .executeTakeFirst();
}

export async function usuarioPorContatoChatwoot(db: Banco, contatoId: number) {
  return db
    .selectFrom('usuarios')
    .select(['id', 'empresa_id'])
    .where('chatwoot_contact_id', '=', contatoId)
    .executeTakeFirst();
}

export async function nomesEmpresas(db: Banco, ids: string[]) {
  if (ids.length === 0) return new Map<string, { nome: string; responsavel: string | null }>();
  const r = await db
    .selectFrom('empresas')
    .select(['id', 'nome', 'responsavel'])
    .where('id', 'in', ids)
    .execute();
  return new Map(r.map((e) => [e.id, { nome: e.nome, responsavel: e.responsavel }]));
}

export async function nomesUsuarios(db: Banco, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const r = await db.selectFrom('usuarios').select(['id', 'nome']).where('id', 'in', ids).execute();
  return new Map(r.map((u) => [u.id, u.nome]));
}

export async function atritosDaEmpresa(db: Banco, empresaId: string, limite = 50) {
  return db
    .selectFrom('atritos')
    .selectAll()
    .where('empresa_id', '=', empresaId)
    .orderBy('ocorrido_em', 'desc')
    .limit(limite)
    .execute();
}

export const SEM_TIME = '-';
export interface FiltroUsuarios {
  /** Time (área) da pessoa no cliente, sem diferença de maiúscula; SEM_TIME = não informado. */
  time?: string;
  busca?: string;
  /** risco | atencao | saudavel | sem_dados (sem dados ou ainda não calculado) */
  faixa?: string;
  empresa_id?: string;
  /** ativos (padrão) | inativos | todos */
  situacao?: string;
  /** score (padrão, menor primeiro) | queda | nome | empresa */
  ordem?: string;
  limite?: number;
  pagina?: number;
}

/** Todos os usuários com a saúde atual, paginado. Devolve também o total por faixa para os filtros. */
export async function listarUsuariosComSaude(db: Banco, f: FiltroUsuarios) {
  const limite = Math.min(Math.max(f.limite ?? 50, 1), 200);
  const pagina = Math.max(f.pagina ?? 1, 1);
  const digitos = (f.busca ?? '').replace(/\D/g, '');

  const base = db
    .selectFrom('usuarios as u')
    .innerJoin('empresas as e', 'e.id', 'u.empresa_id')
    .leftJoin('saude_atual as s', (j) =>
      j.onRef('s.entidade_id', '=', 'u.id').on('s.entidade_tipo', '=', 'usuario'),
    )
    .$if(f.situacao !== 'todos', (q) => q.where('u.ativo', '=', f.situacao !== 'inativos'))
    .$if(!!f.empresa_id, (q) => q.where('u.empresa_id', '=', f.empresa_id as string))
    .$if(!!f.busca, (q) =>
      q.where((eb) =>
        eb.or([
          eb('u.nome', 'ilike', `%${f.busca}%`),
          eb('u.email', 'ilike', `%${f.busca}%`),
          eb('e.nome', 'ilike', `%${f.busca}%`),
          ...(digitos.length >= 4 ? [eb('u.telefone', 'like', `%${digitos}%`)] : []),
        ]),
      ),
    );

  const chaveTime = sql<string>`coalesce(nullif(lower(btrim(u.area)), ''), ${SEM_TIME})`;
  const doTime = f.time ? base.where(chaveTime, '=', f.time.trim().toLowerCase()) : base;
  const comFaixa = doTime
    .$if(f.faixa === 'sem_dados', (q) => q.where('s.score', 'is', null))
    .$if(!!f.faixa && f.faixa !== 'sem_dados', (q) => q.where('s.faixa', '=', f.faixa as string));

  const [linhas, total, porFaixa, times] = await Promise.all([
    comFaixa
      .select([
        'u.id',
        'u.nome',
        'u.area',
        'u.telefone',
        'u.email',
        'u.ativo',
        'u.interno',
        'u.chatwoot_contact_id',
        'u.jira_account_id',
        'u.empresa_id',
        'e.nome as empresa_nome',
        's.score',
        's.faixa',
        's.tendencia_7d',
        's.contexto',
      ])
      .$call((q) => {
        if (f.ordem === 'nome') return q.orderBy('u.nome');
        if (f.ordem === 'time')
          return q.orderBy(sql`nullif(lower(btrim(u.area)), '') ASC NULLS LAST`).orderBy('u.nome');
        if (f.ordem === 'empresa') return q.orderBy('e.nome').orderBy('u.nome');
        if (f.ordem === 'queda') return q.orderBy(sql`s.tendencia_7d ASC NULLS LAST`).orderBy('u.nome');
        return q.orderBy(sql`s.score ASC NULLS LAST`).orderBy('u.nome');
      })
      .limit(limite)
      .offset((pagina - 1) * limite)
      .execute(),
    comFaixa.select(sql<number>`count(*)::int`.as('n')).executeTakeFirstOrThrow(),
    doTime
      .select([
        sql<string>`CASE WHEN s.score IS NULL THEN 'sem_dados' ELSE s.faixa END`.as('faixa'),
        sql<number>`count(*)::int`.as('n'),
      ])
      .groupBy(sql`CASE WHEN s.score IS NULL THEN 'sem_dados' ELSE s.faixa END`)
      .execute(),
    base
      .select([
        chaveTime.as('valor'),
        sql<string>`coalesce(mode() WITHIN GROUP (ORDER BY nullif(btrim(u.area), '')), '')`.as('nome'),
        sql<number>`count(*)::int`.as('n'),
        sql<number | null>`round(avg(s.score))::int`.as('media'),
      ])
      .groupBy(sql`1`)
      .orderBy(sql`3 DESC`)
      .execute(),
  ]);

  return {
    itens: linhas.map(({ contexto, ...l }) => ({
      ...l,
      motivo_principal: (contexto as { motivoPrincipal?: string | null } | null)?.motivoPrincipal ?? null,
    })),
    total: total.n,
    pagina,
    limite,
    times,
    por_faixa: Object.fromEntries(porFaixa.map((p) => [p.faixa, p.n])),
  };
}

export interface IndicadoresEmpresa {
  msgs_7d: number;
  /** Média semanal de mensagens nas 12 semanas antes destes 7 dias. */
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
}

/** Números dos cards da página da empresa (os hexágonos). */
export async function indicadoresEmpresa(db: Banco, id: string): Promise<IndicadoresEmpresa> {
  const r = await sql<IndicadoresEmpresa>`
    WITH te AS (
      SELECT t.* FROM tickets t JOIN ticket_empresas x ON x.chave = t.chave WHERE x.empresa_id = ${id}
    )
    SELECT
      (SELECT coalesce(sum(mensagens_cliente), 0)::int FROM metricas_diarias
        WHERE empresa_id = ${id} AND dia > current_date - 7) AS msgs_7d,
      (SELECT round(sum(mensagens_cliente)::numeric / 12, 1)::float FROM metricas_diarias
        WHERE empresa_id = ${id} AND dia > current_date - 91 AND dia <= current_date - 7
        HAVING count(*) > 0) AS msgs_media_semana,
      (SELECT (sum(soma_primeira_resposta_seg) / nullif(sum(n_primeira_resposta), 0))::int FROM metricas_diarias
        WHERE empresa_id = ${id} AND dia > current_date - 30) AS resposta_seg,
      (SELECT (sum(soma_primeira_resposta_seg) / nullif(sum(n_primeira_resposta), 0))::int FROM metricas_diarias
        WHERE dia > current_date - 30) AS resposta_geral_seg,
      (SELECT count(*)::int FROM te WHERE area = 'suporte' AND status IN ('aberto', 'aguardando_cliente')) AS sup_abertos,
      (SELECT count(*)::int FROM te WHERE area = 'suporte' AND status IN ('aberto', 'aguardando_cliente')
        AND prioridade = 'critica') AS sup_criticos,
      (SELECT extract(epoch FROM avg(resolvido_em - criado_em))::int FROM te
        WHERE area = 'suporte' AND resolvido_em > now() - interval '30 days') AS resolucao_media_seg,
      (SELECT count(*)::int FROM te WHERE area = 'suporte' AND reaberturas > 0
        AND coalesce(resolvido_em, atualizado_em) > now() - interval '30 days') AS reabertos_30d,
      (SELECT count(*)::int FROM te WHERE area = 'dev' AND natureza = 'bug'
        AND status IN ('aberto', 'aguardando_cliente')) AS dsmm_abertos,
      (SELECT coalesce(array_agg(chave ORDER BY criado_em), '{}') FROM (
        SELECT chave, criado_em FROM te WHERE area = 'dev' AND natureza = 'bug'
          AND status IN ('aberto', 'aguardando_cliente') ORDER BY criado_em LIMIT 3) d) AS dsmm_chaves,
      (SELECT count(*)::int FROM atritos WHERE empresa_id = ${id} AND resolvido_em IS NULL
        AND ocorrido_em > now() - interval '180 days') AS atritos_ativos,
      (SELECT count(*)::int FROM elogios WHERE empresa_id = ${id} AND tipo = 'elogio'
        AND ocorrido_em > now() - interval '60 days') AS elogios_60d`.execute(db);
  return r.rows[0] as IndicadoresEmpresa;
}

/** O que as luzes do rodapé precisam: último lote de cada fonte, rejeitados recentes, TPV e o sync agendado. */
/** Grava a verificação e devolve só o que mudou (caiu ou voltou), para virar log sem encher a lista. */
export async function gravarConexoes(
  db: Banco,
  itens: { id: string; ok: boolean; latencia_ms: number | null; erro: string | null; leu_dados: boolean }[],
) {
  return db.transaction().execute(async (tx) => {
    const antes = new Map(
      (await tx.selectFrom('conexoes').selectAll().forUpdate().execute()).map((c) => [c.id, c]),
    );
    const mudaram: { id: string; ok: boolean; erro: string | null }[] = [];
    const agora = new Date();
    for (const i of itens) {
      const a = antes.get(i.id);
      const mudou = !a || a.ok !== i.ok;
      // primeira verificação que já dá certo não é notícia
      if (a ? mudou : !i.ok) mudaram.push({ id: i.id, ok: i.ok, erro: i.erro });
      const linha = {
        ok: i.ok,
        latencia_ms: i.latencia_ms,
        erro: i.ok ? null : i.erro,
        desde: a && !mudou ? a.desde : agora,
        verificado_em: agora,
        dados_em: i.leu_dados ? agora : (a?.dados_em ?? null),
      };
      await tx
        .insertInto('conexoes')
        .values({ id: i.id, ...linha })
        .onConflict((oc) => oc.column('id').doUpdateSet(linha))
        .execute();
    }
    return mudaram;
  });
}

export async function dadosIntegracoes(db: Banco) {
  const [conexoes, lotes, tpv, ciclo] = await Promise.all([
    db.selectFrom('conexoes').selectAll().execute(),
    sql<{ fonte: string; ultimo: Date; rejeitados_24h: number; lotes_24h: number }>`
      SELECT fonte, max(recebido_em) AS ultimo,
             coalesce(sum(jsonb_array_length(coalesce(resumo->'rejeitados', '[]'::jsonb)))
               FILTER (WHERE recebido_em > now() - interval '24 hours'), 0)::int AS rejeitados_24h,
             count(*) FILTER (WHERE recebido_em > now() - interval '24 hours')::int AS lotes_24h
        FROM lotes_ingestao GROUP BY fonte`.execute(db),
    sql<{ ultimo: Date | null; mes: string | null }>`
      SELECT max(atualizado_em) AS ultimo, to_char(max(mes), 'YYYY-MM') AS mes FROM tpv_mensal`.execute(db),
    sql<{ status: string; iniciado_em: Date; erro: string | null; simulado: boolean }>`
      SELECT status, iniciado_em, erro, simulado FROM sync_execucoes
       WHERE fonte = '_ciclo' ORDER BY iniciado_em DESC LIMIT 1`.execute(db),
  ]);
  return {
    conexoes: new Map(conexoes.map((c) => [c.id, c])),
    lotes: new Map(lotes.rows.map((l) => [l.fonte, l])),
    tpv: tpv.rows[0] ?? { ultimo: null, mes: null },
    ciclo: ciclo.rows[0] ?? null,
  };
}
