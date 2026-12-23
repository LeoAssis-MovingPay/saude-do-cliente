import { type RegrasSuporte, lerRegras } from '@saude/contracts';
import { sql } from 'kysely';
import type { Banco } from '../conexao';

export async function regras(db: Banco): Promise<RegrasSuporte> {
  const r = await db.selectFrom('suporte_regras').select('regras').executeTakeFirst();
  return lerRegras(r?.regras);
}

export async function autoria(db: Banco) {
  return db.selectFrom('suporte_regras').select(['atualizado_por', 'atualizado_em']).executeTakeFirst();
}

export async function salvarRegras(db: Banco, r: RegrasSuporte, por: string) {
  await db
    .updateTable('suporte_regras')
    .set({ regras: JSON.stringify(r), atualizado_por: por, atualizado_em: new Date() })
    .execute();
}

/** A rotina roda na próxima batida do cron, mesmo pausada ou fora do horário. */
export async function pedirRodada(db: Banco) {
  await db.updateTable('suporte_rotina').set({ pedido_em: new Date() }).execute();
}

// ---------------- Equipe ----------------

export async function equipe(db: Banco) {
  return db
    .selectFrom('equipe_interna')
    .select(['telefone', 'nome', 'origem'])
    .orderBy(sql`nome nulls first`)
    .execute();
}

export async function incluirNaEquipe(db: Banco, telefone: string, nome: string) {
  await db
    .insertInto('equipe_interna')
    .values({ telefone, nome, origem: 'manual' })
    .onConflict((oc) => oc.column('telefone').doUpdateSet({ nome }))
    .execute();
}

/** Os que vêm do .env (origem config) voltariam a cada subida do worker: não saem por aqui. */
export async function tirarDaEquipe(db: Banco, telefone: string) {
  const r = await db
    .deleteFrom('equipe_interna')
    .where('telefone', '=', telefone)
    .where('origem', '<>', 'config')
    .executeTakeFirst();
  return Number(r.numDeletedRows) > 0;
}

export async function descartarCandidato(db: Banco, telefone: string) {
  await db
    .insertInto('equipe_descartes')
    .values({ telefone })
    .onConflict((oc) => oc.doNothing())
    .execute();
}

export async function gravarParticipantes(
  db: Banco,
  p: { telefone: string; conversa_ref: string; nome: string | null }[],
) {
  if (p.length)
    await sql`
      insert into suporte_participantes (telefone, conversa_ref, nome)
      select distinct on (x.telefone, x.conversa_ref) x.telefone, x.conversa_ref, x.nome
      from jsonb_to_recordset(${JSON.stringify(p)}::jsonb) as x(telefone text, conversa_ref text, nome text)
      on conflict (telefone, conversa_ref) do update set
        nome = coalesce(excluded.nome, suporte_participantes.nome), visto_em = now()`.execute(db);
  await db
    .deleteFrom('suporte_participantes')
    .where('visto_em', '<', sql<Date>`now() - interval '60 days'`)
    .execute();
}

export interface CandidatoEquipe {
  telefone: string;
  nome: string | null;
  grupos: number;
  exemplos: string[];
}

/** Fala em 2 grupos ou mais e ninguém disse ainda se é colega ou cliente. */
export async function candidatos(db: Banco): Promise<CandidatoEquipe[]> {
  const r = await sql<CandidatoEquipe>`
    select p.telefone, max(p.nome) as nome, count(*)::int as grupos,
           (array_agg(coalesce(c.nome, p.conversa_ref) order by p.visto_em desc))[1:4] as exemplos
    from suporte_participantes p
    left join conversas_espera c on c.conversa_ref = p.conversa_ref
    where not exists (select 1 from equipe_interna e where e.telefone = p.telefone)
      and not exists (select 1 from equipe_descartes d where d.telefone = p.telefone)
    group by p.telefone
    having count(*) >= 2
    order by count(*) desc, max(p.nome)
    limit 50`.execute(db);
  return r.rows;
}
