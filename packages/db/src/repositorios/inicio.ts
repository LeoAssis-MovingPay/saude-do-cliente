import { sql } from 'kysely';
import type { Banco } from '../conexao';

/**
 * Tudo da tela inicial numa leitura só. Lê agregados (`saude_atual`, `saude_snapshots`,
 * `metricas_diarias`), tickets, atritos e sugestões — nunca `mensagens`.
 */

export type PeriodoEvolucao = '4sem' | '12sem' | '6m' | '12m';

const DIA = 86_400_000;

function delta(atual: number | null, anterior: number | null) {
  return atual === null || anterior === null ? null : atual - anterior;
}

/** Média do score das empresas e quantas em risco num instante (último snapshot de cada uma até lá). */
async function fotoDaCarteira(db: Banco, ate: Date) {
  const r = await sql<{ media: number | null; risco: number; total: number }>`
    SELECT round(avg(score))::int AS media,
           count(*) FILTER (WHERE faixa = 'risco')::int AS risco,
           count(*)::int AS total
      FROM (
        SELECT DISTINCT ON (s.entidade_id) s.score, s.faixa
          FROM saude_snapshots s
          JOIN empresas e ON e.id = s.entidade_id AND e.ativo AND NOT e.oculta AND NOT e.interna
         WHERE s.entidade_tipo = 'empresa' AND s.calculado_em <= ${ate}
           AND s.calculado_em > ${ate}::timestamptz - interval '30 days'
         ORDER BY s.entidade_id, s.calculado_em DESC
      ) x`.execute(db);
  return r.rows[0] ?? { media: null, risco: 0, total: 0 };
}

async function respostaWhatsapp(db: Banco, de: Date, ate: Date) {
  const r = await sql<{ media: number | null; p80: number | null; n: number }>`
    SELECT round(avg(primeira_resposta_seg))::int AS media,
           round(percentile_cont(0.8) WITHIN GROUP (ORDER BY primeira_resposta_seg))::int AS p80,
           count(*)::int AS n
      FROM atendimentos
     WHERE primeira_resposta_seg IS NOT NULL AND inicio_em >= ${de} AND inicio_em < ${ate}`.execute(db);
  return r.rows[0] ?? { media: null, p80: null, n: 0 };
}

async function respostaJira(db: Banco, de: Date, ate: Date) {
  const r = await sql<{ media: number | null; n: number }>`
    SELECT round(avg(extract(epoch FROM primeira_resposta_em - criado_em)))::int AS media, count(*)::int AS n
      FROM tickets
     WHERE primeira_resposta_em IS NOT NULL AND criado_em >= ${de} AND criado_em < ${ate}`.execute(db);
  return r.rows[0] ?? { media: null, n: 0 };
}

export async function indicadores(db: Banco, dias: number, agora = new Date()) {
  const inicio = new Date(agora.getTime() - dias * DIA);
  const anterior = new Date(agora.getTime() - 2 * dias * DIA);
  const [atual, faixas, antes, wa, waAntes, jira, jiraAntes, abertos, sugestoesPend, pendencias, lotes] =
    await Promise.all([
      sql<{ media: number | null; risco: number; com_dados: number; total: number }>`
        SELECT round(avg(s.score))::int AS media,
               count(*) FILTER (WHERE s.faixa = 'risco')::int AS risco,
               count(s.score)::int AS com_dados,
               count(*)::int AS total
          FROM empresas e
          LEFT JOIN saude_atual s ON s.entidade_tipo = 'empresa' AND s.entidade_id = e.id
         WHERE e.ativo AND NOT e.oculta AND NOT e.interna`.execute(db),
      sql<{ faixa: string; n: number }>`
        SELECT CASE WHEN s.score IS NULL THEN 'sem_dados' ELSE s.faixa END AS faixa, count(*)::int AS n
          FROM empresas e
          LEFT JOIN saude_atual s ON s.entidade_tipo = 'empresa' AND s.entidade_id = e.id
         WHERE e.ativo AND NOT e.oculta AND NOT e.interna
         GROUP BY 1`.execute(db),
      fotoDaCarteira(db, inicio),
      respostaWhatsapp(db, inicio, agora),
      respostaWhatsapp(db, anterior, inicio),
      respostaJira(db, inicio, agora),
      respostaJira(db, anterior, inicio),
      sql<{
        n: number;
      }>`SELECT count(*)::int AS n FROM tickets WHERE status IN ('aberto', 'aguardando_cliente')`.execute(db),
      sql<{ n: number }>`SELECT count(*)::int AS n FROM sugestoes WHERE status = 'pendente'`.execute(db),
      sql<{ n: number }>`SELECT count(*)::int AS n FROM pendencias_cadastro WHERE status = 'aberta'`.execute(
        db,
      ),
      sql<{ fonte: string; em: Date }>`
        SELECT fonte, max(recebido_em) AS em FROM lotes_ingestao GROUP BY fonte`.execute(db),
    ]);
  const a = atual.rows[0] ?? { media: null, risco: 0, com_dados: 0, total: 0 };
  return {
    dias,
    saude_media: { valor: a.media, delta: delta(a.media, antes.total ? antes.media : null) },
    em_risco: { valor: a.risco, de: a.com_dados, delta: antes.total ? a.risco - antes.risco : null },
    empresas: { total: a.total, com_dados: a.com_dados },
    faixas: Object.fromEntries(faixas.rows.map((f) => [f.faixa, f.n])) as Record<string, number>,
    resposta_whatsapp: {
      media_seg: wa.media,
      p80_seg: wa.p80,
      atendimentos: wa.n,
      delta_seg: delta(wa.media, waAntes.media),
    },
    resposta_jira: { media_seg: jira.media, tickets: jira.n, delta_seg: delta(jira.media, jiraAntes.media) },
    tickets_abertos: abertos.rows[0]?.n ?? 0,
    sugestoes_pendentes: sugestoesPend.rows[0]?.n ?? 0,
    pendencias_entrada: pendencias.rows[0]?.n ?? 0,
    ultimo_lote: Object.fromEntries(lotes.rows.map((l) => [l.fonte, l.em])) as Record<string, Date>,
  };
}

/** Média do score da carteira por semana ou mês (média dos snapshots de empresas no intervalo). */
export async function evolucao(db: Banco, periodo: PeriodoEvolucao, fuso = 'America/Sao_Paulo') {
  const porMes = periodo === '6m' || periodo === '12m';
  const n = { '4sem': 4, '12sem': 12, '6m': 6, '12m': 12 }[periodo];
  const unidade = porMes ? 'month' : 'week';
  const r = await sql<{ inicio: string; media: number | null; risco: number; atencao: number }>`
    WITH buckets AS (
      SELECT generate_series(
               date_trunc(${unidade}, (now() AT TIME ZONE ${fuso})) - (${n - 1}::int * ${sql.raw(`interval '1 ${unidade}'`)}),
               date_trunc(${unidade}, (now() AT TIME ZONE ${fuso})),
               ${sql.raw(`interval '1 ${unidade}'`)}
             ) AS inicio
    )
    SELECT b.inicio::date::text AS inicio,
           round(avg(s.score))::int AS media,
           count(*) FILTER (WHERE s.faixa = 'risco')::int AS risco,
           count(*) FILTER (WHERE s.faixa = 'atencao')::int AS atencao
      FROM buckets b
      LEFT JOIN saude_snapshots s
        ON s.entidade_tipo = 'empresa'
       AND (s.calculado_em AT TIME ZONE ${fuso}) >= b.inicio
       AND (s.calculado_em AT TIME ZONE ${fuso}) < b.inicio + ${sql.raw(`interval '1 ${unidade}'`)}
     GROUP BY b.inicio
     ORDER BY b.inicio`.execute(db);
  return { periodo, unidade: porMes ? 'mes' : 'semana', pontos: r.rows };
}

/** Empresas que mudaram de faixa no período (só entre faixas reais, não de/para "sem dados"). */
export async function mudancasDeFaixa(db: Banco, dias: number) {
  return db
    .selectFrom('saude_atual as s')
    .innerJoin('empresas as e', 'e.id', 's.entidade_id')
    .select(['e.id', 'e.nome', 's.score', 's.faixa', 's.faixa_anterior', 's.faixa_mudou_em'])
    .where('e.oculta', '=', false)
    .where('e.interna', '=', false)
    .where('s.entidade_tipo', '=', 'empresa')
    .where('s.faixa_mudou_em', '>=', new Date(Date.now() - dias * DIA))
    .where('s.faixa', '!=', 'sem_dados')
    .where('s.faixa_anterior', 'is not', null)
    .where('s.faixa_anterior', '!=', 'sem_dados')
    .orderBy('s.faixa_mudou_em', 'desc')
    .limit(10)
    .execute();
}

/** Motivos mais recorrentes no período (somando o que o Grok classificou em mensagens e tickets). */
export async function motivosRecorrentes(db: Banco, dias: number) {
  const r = await sql<{ codigo: string; descricao: string | null; n: number }>`
    SELECT m.key AS codigo, mo.descricao, sum(m.value::int)::int AS n
      FROM metricas_diarias md
      CROSS JOIN LATERAL jsonb_each_text(md.motivos) m
      LEFT JOIN motivos mo ON mo.codigo = m.key
     WHERE md.dia >= (now() - ${`${dias} days`}::interval)::date
     GROUP BY m.key, mo.descricao
     ORDER BY n DESC
     LIMIT 5`.execute(db);
  return r.rows;
}

/** Quem mais acionou o suporte: mensagens de cliente e tickets criados no período. */
export async function quemMaisAcionou(db: Banco, dias: number) {
  const r = await sql<{ id: string; nome: string; mensagens: number; tickets: number }>`
    SELECT e.id, e.nome, sum(md.mensagens_cliente)::int AS mensagens, sum(md.tickets_criados)::int AS tickets
      FROM metricas_diarias md
      JOIN empresas e ON e.id = md.empresa_id AND NOT e.oculta AND NOT e.interna
     WHERE md.dia >= (now() - ${`${dias} days`}::interval)::date
     GROUP BY e.id, e.nome
    HAVING sum(md.mensagens_cliente) + sum(md.tickets_criados) > 0
     ORDER BY sum(md.mensagens_cliente) + sum(md.tickets_criados) DESC
     LIMIT 5`.execute(db);
  return r.rows;
}

/** As 5 empresas com menor score (só as que têm dados), com os números do período. */
/** As de menor score (candidatas); a API reordena pela prioridade (saúde × peso do TPV). */
export async function precisamDeAtencao(db: Banco, dias: number, limite = 5) {
  const r = await sql<{
    id: string;
    nome: string;
    responsavel: string | null;
    score: number;
    faixa: string;
    tendencia_7d: number;
    motivo_principal: string | null;
    mensagens: number;
    tickets_abertos: number;
    resposta_seg: number | null;
  }>`
    SELECT e.id, e.nome, e.responsavel, s.score, s.faixa, s.tendencia_7d,
           s.contexto->>'motivoPrincipal' AS motivo_principal,
           coalesce(m.mensagens, 0)::int AS mensagens,
           (SELECT count(*) FROM tickets t
             WHERE t.empresa_id = e.id AND t.status IN ('aberto', 'aguardando_cliente'))::int AS tickets_abertos,
           m.resposta_seg
      FROM saude_atual s
      JOIN empresas e ON e.id = s.entidade_id AND e.ativo AND NOT e.oculta AND NOT e.interna
      LEFT JOIN LATERAL (
        SELECT sum(mensagens_cliente) AS mensagens,
               round(sum(soma_primeira_resposta_seg)::numeric / nullif(sum(n_primeira_resposta), 0))::int AS resposta_seg
          FROM metricas_diarias
         WHERE empresa_id = e.id AND dia >= (now() - ${`${dias} days`}::interval)::date
      ) m ON true
     WHERE s.entidade_tipo = 'empresa' AND s.score IS NOT NULL
     ORDER BY s.score, s.tendencia_7d, e.nome
     LIMIT ${limite}`.execute(db);
  return r.rows;
}

export type TipoDestaque =
  | 'atrito'
  | 'ticket_resolvido'
  | 'caiu_faixa'
  | 'subiu_faixa'
  | 'sugestao'
  | 'ajuste';

export interface Destaque {
  tipo: TipoDestaque;
  rotulo: string;
  empresa_id: string | null;
  empresa: string | null;
  titulo: string;
  descricao: string | null;
  quando: Date;
  gravidade?: string;
}

const NOME_FAIXA: Record<string, string> = { risco: 'Risco', atencao: 'Atenção', saudavel: 'Saudável' };
const ORDEM: Record<string, number> = { risco: 0, atencao: 1, saudavel: 2 };
const GRAV: Record<string, string> = { alta: 'Atrito alto', media: 'Atrito médio', baixa: 'Atrito baixo' };

/**
 * O que aconteceu de importante no período, para o carrossel: atritos registrados, tickets críticos
 * ou altos resolvidos, mudanças de faixa, sugestões do Grok esperando decisão e ajustes manuais.
 */
export async function destaques(db: Banco, dias: number) {
  const desde = new Date(Date.now() - dias * DIA);
  const [atritos, tickets, faixas, sugestoes, ajustes] = await Promise.all([
    db
      .selectFrom('atritos as a')
      .innerJoin('empresas as e', 'e.id', 'a.empresa_id')
      .where('e.oculta', '=', false)
      .where('e.interna', '=', false)
      .select([
        'a.empresa_id',
        'e.nome',
        'a.titulo',
        'a.descricao',
        'a.gravidade',
        'a.ocorrido_em',
        'a.criado_por',
        'a.origem',
      ])
      .where('a.ocorrido_em', '>=', desde)
      .orderBy('a.ocorrido_em', 'desc')
      .limit(20)
      .execute(),
    db
      .selectFrom('tickets as t')
      .leftJoin('empresas as e', 'e.id', 't.empresa_id')
      .select([
        't.chave',
        't.resumo',
        't.prioridade',
        't.criado_em',
        't.resolvido_em',
        't.empresa_id',
        'e.nome',
      ])
      .where('t.status', '=', 'resolvido')
      .where('t.prioridade', 'in', ['critica', 'alta'])
      .where('t.resolvido_em', '>=', desde)
      .orderBy('t.resolvido_em', 'desc')
      .limit(20)
      .execute(),
    mudancasDeFaixa(db, dias),
    db
      .selectFrom('sugestoes as s')
      .leftJoin('empresas as e', 'e.id', 's.empresa_id')
      .select(['s.empresa_id', 'e.nome', 's.tipo', 's.payload', 's.criada_em'])
      .where('s.status', '=', 'pendente')
      .where('s.tipo', '=', 'atrito')
      .where('s.criada_em', '>=', desde)
      .orderBy('s.criada_em', 'desc')
      .limit(10)
      .execute(),
    db
      .selectFrom('ajustes_manuais as a')
      .innerJoin('empresas as e', 'e.id', 'a.empresa_id')
      .where('e.oculta', '=', false)
      .where('e.interna', '=', false)
      .select(['a.empresa_id', 'e.nome', 'a.valor', 'a.nota', 'a.criado_por', 'a.criado_em'])
      .where('a.criado_em', '>=', desde)
      .orderBy('a.criado_em', 'desc')
      .limit(10)
      .execute(),
  ]);

  const itens: Destaque[] = [
    ...atritos.map((a) => ({
      tipo: 'atrito' as const,
      rotulo: GRAV[a.gravidade] ?? 'Atrito',
      gravidade: a.gravidade,
      empresa_id: a.empresa_id,
      empresa: a.nome,
      titulo: a.titulo,
      descricao: [a.descricao, a.origem === 'grok' ? 'Sugerido pelo Grok' : `Registrado por ${a.criado_por}`]
        .filter(Boolean)
        .join(' · '),
      quando: a.ocorrido_em,
    })),
    ...tickets.map((t) => {
      const diasAberto = t.resolvido_em
        ? Math.max(1, Math.round((+t.resolvido_em - +t.criado_em) / DIA))
        : null;
      return {
        tipo: 'ticket_resolvido' as const,
        rotulo: 'Ticket resolvido',
        empresa_id: t.empresa_id,
        empresa: t.nome,
        titulo: `${t.chave}${t.resumo ? ` · ${t.resumo}` : ''}`,
        descricao: `${t.prioridade === 'critica' ? 'Crítico' : 'Alto'}${diasAberto ? `, aberto por ${diasAberto} dia(s)` : ''}`,
        quando: t.resolvido_em as Date,
      };
    }),
    ...faixas.map((f) => {
      const caiu = (ORDEM[f.faixa] ?? 0) < (ORDEM[f.faixa_anterior ?? ''] ?? 0);
      return {
        tipo: caiu ? ('caiu_faixa' as const) : ('subiu_faixa' as const),
        rotulo: 'Mudou de faixa',
        empresa_id: f.id,
        empresa: f.nome,
        titulo: `${caiu ? 'Caiu' : 'Subiu'} de ${NOME_FAIXA[f.faixa_anterior ?? ''] ?? f.faixa_anterior} para ${NOME_FAIXA[f.faixa] ?? f.faixa} (${f.score})`,
        descricao: null,
        quando: f.faixa_mudou_em as Date,
      };
    }),
    ...sugestoes.map((s) => {
      const p = (s.payload ?? {}) as { titulo?: string; descricao?: string; resumo?: string };
      return {
        tipo: 'sugestao' as const,
        rotulo: 'Sugestão do Grok',
        empresa_id: s.empresa_id,
        empresa: s.nome,
        titulo: p.titulo ?? 'Possível atrito',
        descricao: 'Aguardando aprovação na fila de sugestões.',
        quando: s.criada_em,
      };
    }),
    ...ajustes.map((a) => ({
      tipo: 'ajuste' as const,
      rotulo: a.valor > 0 ? 'Elogio' : 'Ajuste manual',
      empresa_id: a.empresa_id,
      empresa: a.nome,
      titulo: a.nota,
      descricao: `${a.valor > 0 ? '+' : ''}${a.valor} no ajuste · ${a.criado_por}`,
      quando: a.criado_em,
    })),
  ];
  itens.sort((x, y) => +new Date(y.quando) - +new Date(x.quando));

  return {
    itens: itens.slice(0, 30),
    resumo: {
      atritos_novos: atritos.length,
      criticos_resolvidos: tickets.filter((t) => t.prioridade === 'critica').length,
      mudancas_de_faixa: faixas.length,
      sugestoes: sugestoes.length,
    },
  };
}

/** Último resumo semanal escrito pelo Grok, se houver. */
export async function ultimoResumo(db: Banco) {
  return (
    (await db
      .selectFrom('relatorios_semanais')
      .select(['semana', 'resumo', 'gerado_em'])
      .orderBy('semana', 'desc')
      .limit(1)
      .executeTakeFirst()) ?? null
  );
}
