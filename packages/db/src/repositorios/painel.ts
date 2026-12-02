import { sql } from 'kysely';
import type { Banco } from '../conexao';

/** Lista de empresas com a saúde atual, para a tela Empresas e a visão geral. */
export async function listarEmpresasComSaude(
  db: Banco,
  filtros: { busca?: string; faixa?: string; limite?: number },
) {
  return db
    .selectFrom('empresas as e')
    .leftJoin('saude_atual as s', (j) =>
      j.onRef('s.entidade_id', '=', 'e.id').on('s.entidade_tipo', '=', 'empresa'),
    )
    .select([
      'e.id',
      'e.nome',
      'e.responsavel',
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
    ])
    .where('e.ativo', '=', true)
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
    .execute();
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

export interface FiltroUsuarios {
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

  const comFaixa = base
    .$if(f.faixa === 'sem_dados', (q) => q.where('s.score', 'is', null))
    .$if(!!f.faixa && f.faixa !== 'sem_dados', (q) => q.where('s.faixa', '=', f.faixa as string));

  const [linhas, total, porFaixa] = await Promise.all([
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
        if (f.ordem === 'empresa') return q.orderBy('e.nome').orderBy('u.nome');
        if (f.ordem === 'queda') return q.orderBy(sql`s.tendencia_7d ASC NULLS LAST`).orderBy('u.nome');
        return q.orderBy(sql`s.score ASC NULLS LAST`).orderBy('u.nome');
      })
      .limit(limite)
      .offset((pagina - 1) * limite)
      .execute(),
    comFaixa.select(sql<number>`count(*)::int`.as('n')).executeTakeFirstOrThrow(),
    base
      .select([
        sql<string>`CASE WHEN s.score IS NULL THEN 'sem_dados' ELSE s.faixa END`.as('faixa'),
        sql<number>`count(*)::int`.as('n'),
      ])
      .groupBy(sql`CASE WHEN s.score IS NULL THEN 'sem_dados' ELSE s.faixa END`)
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
    por_faixa: Object.fromEntries(porFaixa.map((p) => [p.faixa, p.n])),
  };
}
