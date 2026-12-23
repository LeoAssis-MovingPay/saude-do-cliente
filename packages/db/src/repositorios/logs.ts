import { ORIGENS_SUPORTE, type PainelLogs } from '@saude/contracts';
import { type RawBuilder, sql } from 'kysely';
import type { Banco } from '../conexao';

export type NivelLog = 'info' | 'aviso' | 'erro';

export interface LogNovo {
  nivel: NivelLog;
  origem: string;
  mensagem: string;
  detalhes?: unknown;
  enviado_por?: string | null;
  ocorrido_em?: string | Date;
}

const DIAS_GUARDADOS = 90;
let ultimaLimpeza = 0;

export async function gravar(db: Banco, itens: LogNovo[]) {
  if (!itens.length) return 0;
  await db
    .insertInto('logs')
    .values(
      itens.map((i) => ({
        nivel: i.nivel,
        origem: i.origem.trim().toLowerCase(),
        mensagem: i.mensagem,
        detalhes: i.detalhes === undefined ? null : JSON.stringify(i.detalhes),
        enviado_por: i.enviado_por ?? null,
        ...(i.ocorrido_em ? { ocorrido_em: i.ocorrido_em } : {}),
      })),
    )
    .execute();
  // limpeza no máximo 1x por hora
  if (Date.now() - ultimaLimpeza > 3_600_000) {
    ultimaLimpeza = Date.now();
    await db
      .deleteFrom('logs')
      .where('ocorrido_em', '<', sql<Date>`now() - make_interval(days => ${DIAS_GUARDADOS})`)
      .execute();
  }
  return itens.length;
}

/** Mesma regra de `painelDaOrigem`, em SQL. */
function doPainel(painel: PainelLogs): RawBuilder<boolean> {
  const suporte = sql<boolean>`(${sql.join(
    ORIGENS_SUPORTE.map((o) => sql`origem = ${o} or starts_with(origem, ${`${o}.`})`),
    sql` or `,
  )})`;
  return painel === 'suporte' ? suporte : sql<boolean>`not ${suporte}`;
}

export interface FiltroLogs {
  painel?: PainelLogs;
  nivel?: NivelLog;
  origem?: string;
  q?: string;
  /** id do último item da página anterior (paginação para trás) */
  antes?: string;
  limite: number;
}

export async function listar(db: Banco, f: FiltroLogs) {
  return db
    .selectFrom('logs')
    .select(['id', 'nivel', 'origem', 'mensagem', 'detalhes', 'enviado_por', 'ocorrido_em', 'recebido_em'])
    .$if(!!f.painel, (q) => q.where(doPainel(f.painel as PainelLogs)))
    .$if(!!f.nivel, (q) => q.where('nivel', '=', f.nivel as NivelLog))
    .$if(!!f.origem, (q) => q.where('origem', '=', (f.origem as string).toLowerCase()))
    .$if(!!f.q, (q) =>
      q.where((eb) =>
        eb.or([eb('mensagem', 'ilike', `%${f.q}%`), eb(sql`detalhes::text`, 'ilike', `%${f.q}%`)]),
      ),
    )
    .$if(!!f.antes, (q) => q.where('id', '<', f.antes as string))
    .orderBy('id', 'desc')
    .limit(f.limite)
    .execute();
}

/** Resumo por origem (últimos 7 dias) para os filtros, e erros nas últimas 24 h para o contador do menu. */
export async function resumo(db: Banco, painel?: PainelLogs) {
  const origens = await db
    .selectFrom('logs')
    .select([
      'origem',
      sql<number>`count(*)::int`.as('total'),
      sql<number>`(count(*) filter (where nivel = 'erro'))::int`.as('erros'),
      sql<Date>`max(ocorrido_em)`.as('ultimo'),
    ])
    .where('ocorrido_em', '>', sql<Date>`now() - interval '7 days'`)
    .$if(!!painel, (q) => q.where(doPainel(painel as PainelLogs)))
    .groupBy('origem')
    .orderBy('origem')
    .execute();
  const r = await db
    .selectFrom('logs')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('nivel', '=', 'erro')
    .where('ocorrido_em', '>', sql<Date>`now() - interval '24 hours'`)
    .$if(!!painel, (q) => q.where(doPainel(painel as PainelLogs)))
    .executeTakeFirstOrThrow();
  return { origens, erros_24h: r.n };
}

/** Último registro de uma origem: diz se a última rodada da rotina deu certo. */
export async function ultimoDe(db: Banco, origem: string) {
  return db
    .selectFrom('logs')
    .select(['nivel', 'mensagem', 'ocorrido_em'])
    .where('origem', '=', origem)
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
}
