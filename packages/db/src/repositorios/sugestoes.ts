import { sql } from 'kysely';
import type { Banco } from '../conexao';

export interface NovaSugestao {
  chave: string;
  tipo: 'atrito' | 'vinculo' | 'motivo' | 'elogio';
  empresa_id: string | null;
  confianca: number | null;
  payload: unknown;
}

/** Insere sugestões; a mesma chave nunca entra duas vezes (inclusive se já foi rejeitada). */
export async function inserirSugestoes(
  db: Banco,
  itens: NovaSugestao[],
): Promise<{ novas: number; duplicadas: number }> {
  if (itens.length === 0) return { novas: 0, duplicadas: 0 };
  const r = await db
    .insertInto('sugestoes')
    .values(itens.map((i) => ({ ...i, payload: JSON.stringify(i.payload) })))
    .onConflict((oc) => oc.column('chave').doNothing())
    .returning('id')
    .execute();
  return { novas: r.length, duplicadas: itens.length - r.length };
}

export type StatusSugestao = 'pendente' | 'aprovada' | 'rejeitada';

/**
 * Sugestões por situação. Pendentes: as mais antigas primeiro (fila). Decididas (histórico): as decididas
 * por último primeiro, paginadas por `antes` (decidida_em do último item da página anterior).
 */
export async function listarSugestoes(
  db: Banco,
  f: { status?: StatusSugestao; tipo?: string; limite?: number; antes?: string; busca?: string } = {},
) {
  const status = f.status ?? 'pendente';
  const pendente = status === 'pendente';
  return db
    .selectFrom('sugestoes')
    .leftJoin('empresas', 'empresas.id', 'sugestoes.empresa_id')
    .select([
      'sugestoes.id',
      'sugestoes.chave',
      'sugestoes.tipo',
      'sugestoes.status',
      'sugestoes.confianca',
      'sugestoes.payload',
      'sugestoes.criada_em',
      'sugestoes.decidida_em',
      'sugestoes.decidida_por',
      'sugestoes.empresa_id',
      'empresas.nome as empresa_nome',
      // atrito/elogio: usuário do primeiro telefone da evidência, se já estiver cadastrado
      sql<
        string | null
      >`(SELECT u.id FROM usuarios u WHERE u.telefone = sugestoes.payload->'telefones'->>0)`.as('usuario_id'),
      sql<
        string | null
      >`(SELECT u.nome FROM usuarios u WHERE u.telefone = sugestoes.payload->'telefones'->>0)`.as(
        'usuario_nome',
      ),
    ])
    .where('sugestoes.status', '=', status)
    .$if(!!f.tipo, (q) => q.where('sugestoes.tipo', '=', f.tipo as 'atrito'))
    .$if(!!f.busca, (q) =>
      q.where((eb) =>
        eb.or([
          eb('empresas.nome', 'ilike', `%${f.busca}%`),
          eb(sql`sugestoes.payload::text`, 'ilike', `%${f.busca}%`),
        ]),
      ),
    )
    .$if(!pendente && !!f.antes, (q) => q.where('sugestoes.decidida_em', '<', new Date(f.antes as string)))
    .$if(pendente, (q) => q.orderBy('sugestoes.criada_em'))
    .$if(!pendente, (q) => q.orderBy('sugestoes.decidida_em', 'desc'))
    .limit(f.limite ?? 100)
    .execute();
}

/** Compatibilidade: só as pendentes. */
export function listarPendentes(db: Banco, limite = 100, tipo?: string) {
  return listarSugestoes(db, { status: 'pendente', limite, tipo });
}

/** Quantas sugestões há em cada situação e tipo (abas e filtros da tela). */
export async function contarPorStatus(db: Banco) {
  return db
    .selectFrom('sugestoes')
    .select(['status', 'tipo', sql<number>`count(*)::int`.as('n')])
    .groupBy(['status', 'tipo'])
    .execute();
}

export async function contarPendentes(db: Banco): Promise<number> {
  const r = await db
    .selectFrom('sugestoes')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('status', '=', 'pendente')
    .executeTakeFirstOrThrow();
  return r.n;
}

export async function obterSugestao(db: Banco, id: string) {
  return db.selectFrom('sugestoes').selectAll().where('id', '=', id).executeTakeFirst();
}

export async function decidirSugestao(
  db: Banco,
  id: string,
  status: 'aprovada' | 'rejeitada',
  por: string,
): Promise<boolean> {
  const r = await db
    .updateTable('sugestoes')
    .set({ status, decidida_em: new Date(), decidida_por: por })
    .where('id', '=', id)
    .where('status', '=', 'pendente')
    .executeTakeFirst();
  return Number(r.numUpdatedRows) === 1;
}
