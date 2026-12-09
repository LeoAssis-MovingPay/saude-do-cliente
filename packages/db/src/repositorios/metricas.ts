import { sql } from 'kysely';
import type { Banco } from '../conexao';
import { SEM_VINCULO } from '../tipos';

export interface ParMetrica {
  empresa_id: string;
  /** Usuário ou SEM_VINCULO. */
  usuario_id: string;
  /** YYYY-MM-DD no fuso do negócio. */
  dia: string;
}

/**
 * Recalcula `metricas_diarias` dos pares informados a partir das tabelas de origem.
 * Idempotente: pode rodar quantas vezes quiser para o mesmo par.
 * Lê só o dia de cada par (as partições de `mensagens` limitam a varredura).
 */
export async function recalcularMetricasDiarias(db: Banco, pares: ParMetrica[], fuso = 'America/Sao_Paulo') {
  if (pares.length === 0) return 0;
  const emp = pares.map((p) => p.empresa_id);
  const usr = pares.map((p) => p.usuario_id);
  const dia = pares.map((p) => p.dia);
  const r = await sql`
    WITH alvo AS (
      SELECT DISTINCT empresa_id, usuario_id, dia,
             (dia::timestamp AT TIME ZONE ${fuso}) AS ini,
             ((dia + 1)::timestamp AT TIME ZONE ${fuso}) AS fim
      FROM unnest(${emp}::text[], ${usr}::text[], ${dia}::date[]) AS t(empresa_id, usuario_id, dia)
    ),
    msgs AS (
      SELECT a.empresa_id, a.usuario_id, a.dia, count(m.msg_id)::int AS n
      FROM alvo a
      LEFT JOIN mensagens m
        ON m.empresa_id = a.empresa_id
       AND coalesce(m.usuario_id, ${SEM_VINCULO}) = a.usuario_id
       AND m.lado = 'cliente'
       AND m.enviada_em >= a.ini AND m.enviada_em < a.fim
      GROUP BY 1, 2, 3
    ),
    atd AS (
      SELECT a.empresa_id, a.usuario_id, a.dia,
             count(t.atendimento_ref)::int AS n,
             coalesce(sum(t.primeira_resposta_seg), 0)::bigint AS soma,
             count(t.primeira_resposta_seg)::int AS n_resp
      FROM alvo a
      LEFT JOIN atendimentos t
        ON t.empresa_id = a.empresa_id
       AND coalesce(t.usuario_id, ${SEM_VINCULO}) = a.usuario_id
       AND t.inicio_em >= a.ini AND t.inicio_em < a.fim
      GROUP BY 1, 2, 3
    ),
    tck AS (
      SELECT a.empresa_id, a.usuario_id, a.dia, count(k.chave)::int AS n
      FROM alvo a
      LEFT JOIN tickets k
        ON k.empresa_id = a.empresa_id
       AND coalesce(k.usuario_id, ${SEM_VINCULO}) = a.usuario_id
       AND k.criado_em >= a.ini AND k.criado_em < a.fim AND k.area = 'suporte'
      GROUP BY 1, 2, 3
    ),
    origem_motivo AS (
      SELECT a.empresa_id, a.usuario_id, a.dia, t.motivo
      FROM alvo a JOIN atendimentos t
        ON t.empresa_id = a.empresa_id AND coalesce(t.usuario_id, ${SEM_VINCULO}) = a.usuario_id
       AND t.inicio_em >= a.ini AND t.inicio_em < a.fim
      UNION ALL
      SELECT a.empresa_id, a.usuario_id, a.dia, k.motivo
      FROM alvo a JOIN tickets k
        ON k.empresa_id = a.empresa_id AND coalesce(k.usuario_id, ${SEM_VINCULO}) = a.usuario_id
       AND k.criado_em >= a.ini AND k.criado_em < a.fim AND k.motivo IS NOT NULL AND k.area = 'suporte'
    ),
    mot AS (
      SELECT empresa_id, usuario_id, dia, jsonb_object_agg(motivo, c) AS motivos
      FROM (SELECT empresa_id, usuario_id, dia, motivo, count(*)::int AS c FROM origem_motivo GROUP BY 1, 2, 3, 4) x
      GROUP BY 1, 2, 3
    )
    INSERT INTO metricas_diarias AS md
      (empresa_id, usuario_id, dia, mensagens_cliente, atendimentos, tickets_criados,
       soma_primeira_resposta_seg, n_primeira_resposta, motivos, atualizado_em)
    SELECT a.empresa_id, a.usuario_id, a.dia, msgs.n, atd.n, tck.n, atd.soma, atd.n_resp,
           coalesce(mot.motivos, '{}'::jsonb), now()
    FROM alvo a
    JOIN msgs USING (empresa_id, usuario_id, dia)
    JOIN atd  USING (empresa_id, usuario_id, dia)
    JOIN tck  USING (empresa_id, usuario_id, dia)
    LEFT JOIN mot USING (empresa_id, usuario_id, dia)
    ON CONFLICT (empresa_id, usuario_id, dia) DO UPDATE SET
      mensagens_cliente = excluded.mensagens_cliente,
      atendimentos = excluded.atendimentos,
      tickets_criados = excluded.tickets_criados,
      soma_primeira_resposta_seg = excluded.soma_primeira_resposta_seg,
      n_primeira_resposta = excluded.n_primeira_resposta,
      motivos = excluded.motivos,
      atualizado_em = now()`.execute(db);
  return Number(r.numAffectedRows ?? 0);
}

/**
 * Pares (empresa, usuário, dia) a refazer nos últimos N dias: os que têm mensagem ou SUP e também as linhas
 * que já existem em metricas_diarias. Sem estas, uma linha que perdeu as mensagens (ex.: empresa +
 * _sem_vinculo depois de um cadastro) não seria revisitada e ficaria com a contagem velha, em dobro.
 * Usado pelo script reprocessar-metricas e pelo botão "Recalcular saúde".
 */
export async function paresParaReprocessar(db: Banco, dias: number, fuso: string): Promise<ParMetrica[]> {
  // estatísticas em dia: depois de cargas grandes o planejador sem ANALYZE escolhe planos muito lentos
  await sql`ANALYZE mensagens, atendimentos, tickets, metricas_diarias`.execute(db);
  const r = await sql<ParMetrica>`
    SELECT DISTINCT empresa_id, coalesce(usuario_id, ${SEM_VINCULO}) AS usuario_id,
           (enviada_em AT TIME ZONE ${fuso})::date::text AS dia
      FROM mensagens
     WHERE lado = 'cliente' AND empresa_id IS NOT NULL AND enviada_em >= now() - make_interval(days => ${dias})
    UNION
    SELECT DISTINCT empresa_id, coalesce(usuario_id, ${SEM_VINCULO}), (criado_em AT TIME ZONE ${fuso})::date::text
      FROM tickets
     WHERE empresa_id IS NOT NULL AND area = 'suporte' AND criado_em >= now() - make_interval(days => ${dias})
    UNION
    SELECT empresa_id, usuario_id, dia::text
      FROM metricas_diarias
     WHERE dia >= (now() - make_interval(days => ${dias}))::date`.execute(db);
  return r.rows;
}
