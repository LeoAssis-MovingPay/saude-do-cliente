import { sql } from 'kysely';
import type { Banco } from '../conexao';
import type { PapelConta } from '../tipos';

/** Campos que podem sair da API (nunca o hash da senha). */
const PUBLICOS = [
  'id',
  'nome',
  'email',
  'foto',
  'papel',
  'ativo',
  'trocar_senha',
  'ultimo_login_em',
  'criado_por',
  'criado_em',
] as const;

export async function listar(db: Banco) {
  return db
    .selectFrom('contas')
    .select([
      ...PUBLICOS,
      (eb) =>
        eb
          .selectFrom('sessoes')
          .select(sql<number>`count(*)::int`.as('n'))
          .whereRef('sessoes.conta_id', '=', 'contas.id')
          .where('expira_em', '>', new Date())
          .as('sessoes_ativas'),
    ])
    .orderBy('ativo', 'desc')
    .orderBy('nome')
    .execute();
}

export async function obter(db: Banco, id: string) {
  return db.selectFrom('contas').select(PUBLICOS).where('id', '=', id).executeTakeFirst();
}

/** Para o login: inclui o hash. */
export async function porEmail(db: Banco, email: string) {
  return db
    .selectFrom('contas')
    .selectAll()
    .where(sql`lower(email)`, '=', email.trim().toLowerCase())
    .executeTakeFirst();
}

export async function senhaHash(db: Banco, id: string) {
  const r = await db.selectFrom('contas').select('senha_hash').where('id', '=', id).executeTakeFirst();
  return r?.senha_hash ?? null;
}

export async function criar(
  db: Banco,
  c: {
    nome: string;
    email: string;
    senha_hash: string;
    papel: PapelConta;
    foto: string | null;
    criado_por: string;
    trocar_senha: boolean;
  },
) {
  return db
    .insertInto('contas')
    .values({ ...c, email: c.email.trim().toLowerCase() })
    .returning(PUBLICOS)
    .executeTakeFirstOrThrow();
}

export async function atualizar(
  db: Banco,
  id: string,
  m: Partial<{
    nome: string;
    foto: string | null;
    papel: PapelConta;
    ativo: boolean;
    senha_hash: string;
    trocar_senha: boolean;
    email: string;
  }>,
) {
  return db
    .updateTable('contas')
    .set({ ...m, ...(m.email ? { email: m.email.trim().toLowerCase() } : {}), atualizado_em: new Date() })
    .where('id', '=', id)
    .returning(PUBLICOS)
    .executeTakeFirst();
}

export async function adminsAtivos(db: Banco) {
  const r = await db
    .selectFrom('contas')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('papel', '=', 'admin')
    .where('ativo', '=', true)
    .executeTakeFirstOrThrow();
  return r.n;
}

export async function total(db: Banco) {
  const r = await db
    .selectFrom('contas')
    .select(sql<number>`count(*)::int`.as('n'))
    .executeTakeFirstOrThrow();
  return r.n;
}

// ---------- sessões ----------

export async function criarSessao(
  db: Banco,
  s: { token_hash: string; conta_id: string; expira_em: Date; ip: string | null; navegador: string | null },
) {
  await db.insertInto('sessoes').values(s).execute();
  await db.updateTable('contas').set({ ultimo_login_em: new Date() }).where('id', '=', s.conta_id).execute();
  // limpeza oportunista das vencidas
  await db.deleteFrom('sessoes').where('expira_em', '<', new Date()).execute();
}

/** Conta dona da sessão, se a sessão vale e a conta está ativa. Renova o último uso. */
export async function contaDaSessao(db: Banco, tokenHash: string) {
  const r = await db
    .selectFrom('sessoes as s')
    .innerJoin('contas as c', 'c.id', 's.conta_id')
    .select(['c.id', 'c.nome', 'c.email', 'c.papel', 'c.ativo', 'c.trocar_senha', 's.ultimo_uso_em'])
    .where('s.token_hash', '=', tokenHash)
    .where('s.expira_em', '>', new Date())
    .executeTakeFirst();
  if (!r || !r.ativo) return null;
  // grava o último uso no máximo uma vez por minuto
  if (Date.now() - new Date(r.ultimo_uso_em).getTime() > 60_000)
    await db
      .updateTable('sessoes')
      .set({ ultimo_uso_em: new Date() })
      .where('token_hash', '=', tokenHash)
      .execute();
  return r;
}

export async function encerrarSessao(db: Banco, tokenHash: string) {
  await db.deleteFrom('sessoes').where('token_hash', '=', tokenHash).execute();
}

/** Encerra as sessões de uma conta (troca de senha, desativação), menos a atual se informada. */
export async function encerrarSessoesDaConta(db: Banco, contaId: string, exceto?: string) {
  await db
    .deleteFrom('sessoes')
    .where('conta_id', '=', contaId)
    .$if(!!exceto, (q) => q.where('token_hash', '<>', exceto as string))
    .execute();
}

// ---------- links por e-mail (convite e redefinição) ----------

/** Cria um link novo e invalida os anteriores do mesmo tipo para a conta. */
export async function criarToken(
  db: Banco,
  t: {
    token_hash: string;
    conta_id: string;
    tipo: 'convite' | 'redefinir';
    expira_em: Date;
    criado_por: string | null;
  },
) {
  await db
    .updateTable('tokens_conta')
    .set({ usado_em: new Date() })
    .where('conta_id', '=', t.conta_id)
    .where('usado_em', 'is', null)
    .execute();
  await db.insertInto('tokens_conta').values(t).execute();
}

/** Link válido (não usado, não vencido, conta ativa), com a conta. */
export async function lerToken(db: Banco, tokenHash: string) {
  return db
    .selectFrom('tokens_conta as t')
    .innerJoin('contas as c', 'c.id', 't.conta_id')
    .select(['t.tipo', 't.expira_em', 'c.id as conta_id', 'c.nome', 'c.email'])
    .where('t.token_hash', '=', tokenHash)
    .where('t.usado_em', 'is', null)
    .where('t.expira_em', '>', new Date())
    .where('c.ativo', '=', true)
    .executeTakeFirst();
}

export async function usarToken(db: Banco, tokenHash: string) {
  const r = await db
    .updateTable('tokens_conta')
    .set({ usado_em: new Date() })
    .where('token_hash', '=', tokenHash)
    .where('usado_em', 'is', null)
    .executeTakeFirst();
  return Number(r.numUpdatedRows) > 0;
}
