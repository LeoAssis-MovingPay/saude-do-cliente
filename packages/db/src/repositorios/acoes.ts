import { sql } from 'kysely';
import type { Banco } from '../conexao';

export interface NovaAcao {
  chave: string;
  tipo: string;
  chatwoot_conversation_id: number | null;
  empresa_id: string | null;
  usuario_id: string | null;
  de: unknown;
  para: unknown;
  baseado_em_score: number | null;
  resultado: 'ok' | 'erro';
  erro: string | null;
  executado_em: string;
}

/** Registra a ação feita pelo Grok no Chatwoot. Idempotente pela chave. */
export async function registrarAcao(db: Banco, a: NovaAcao): Promise<'criada' | 'duplicada'> {
  const r = await db
    .insertInto('acoes')
    .values({
      ...a,
      de: a.de === undefined ? null : JSON.stringify(a.de),
      para: a.para === undefined ? null : JSON.stringify(a.para),
    })
    .onConflict((oc) => oc.column('chave').doNothing())
    .returning('chave')
    .execute();
  return r.length ? 'criada' : 'duplicada';
}

/** Já existe nota registrada para a empresa naquele dia (no fuso do negócio)? */
export async function notaRegistradaNoDia(
  db: Banco,
  empresaId: string,
  dia: string,
  fuso = 'America/Sao_Paulo',
) {
  const r = await db
    .selectFrom('acoes')
    .select('chave')
    .where('tipo', '=', 'nota')
    .where('empresa_id', '=', empresaId)
    .where('resultado', '=', 'ok')
    .where(sql`(executado_em AT TIME ZONE ${fuso})::date`, '=', dia)
    .executeTakeFirst();
  return !!r;
}
