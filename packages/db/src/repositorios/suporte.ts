import { sql } from 'kysely';
import type { Insertable, Updateable } from 'kysely';
import type { Banco } from '../conexao';
import type { DemandasTable, ImpedimentosTable, StatusDemanda } from '../tipos';

/** Demanda ligada a um impedimento ainda não resolvido: aparece como "Bloqueada (interno)". */
const bloqueada = sql<boolean>`exists (
  select 1 from demanda_impedimentos di
  join impedimentos i on i.id = di.impedimento_id
  where di.demanda_id = d.id and i.status <> 'resolvido'
)`;

const FECHADAS: StatusDemanda[] = ['concluida', 'descartada'];

export interface FiltroDemandas {
  status?: StatusDemanda[];
  /** id da conta, ou 'sem' para as sem dono */
  dono?: string;
  empresa_id?: string;
  q?: string;
  dias_fechadas: number;
}

export async function listarDemandas(db: Banco, f: FiltroDemandas) {
  return db
    .selectFrom('demandas as d')
    .leftJoin('empresas as e', 'e.id', 'd.empresa_id')
    .leftJoin('contas as c', 'c.id', 'd.dono_id')
    .select([
      'd.id',
      'd.titulo',
      'd.origem',
      'd.origem_link',
      'd.status',
      'd.prioridade',
      'd.empresa_id',
      'e.nome as empresa_nome',
      'd.solicitante',
      'd.dono_id',
      'c.nome as dono_nome',
      'c.foto as dono_foto',
      'd.ticket_chave',
      'd.prazo_em',
      'd.criado_em',
      'd.status_desde',
      'd.concluida_em',
      bloqueada.as('bloqueada'),
    ])
    .$if(!!f.status?.length, (q) => q.where('d.status', 'in', f.status as StatusDemanda[]))
    .$if(!f.status?.length, (q) =>
      q.where((eb) =>
        eb.or([
          eb('d.status', 'not in', FECHADAS),
          eb('d.atualizado_em', '>', sql<Date>`now() - make_interval(days => ${f.dias_fechadas})`),
        ]),
      ),
    )
    .$if(f.dono === 'sem', (q) => q.where('d.dono_id', 'is', null))
    .$if(!!f.dono && f.dono !== 'sem', (q) => q.where('d.dono_id', '=', f.dono as string))
    .$if(!!f.empresa_id, (q) => q.where('d.empresa_id', '=', f.empresa_id as string))
    .$if(!!f.q, (q) =>
      q.where((eb) =>
        eb.or([
          eb('d.titulo', 'ilike', `%${f.q}%`),
          eb('d.descricao', 'ilike', `%${f.q}%`),
          eb('e.nome', 'ilike', `%${f.q}%`),
          eb('d.ticket_chave', 'ilike', `%${f.q}%`),
          eb('d.solicitante', 'ilike', `%${f.q}%`),
        ]),
      ),
    )
    .orderBy(sql`case d.prioridade when 'critica' then 0 when 'alta' then 1 when 'media' then 2 else 3 end`)
    .orderBy('d.criado_em', 'asc')
    .limit(1000)
    .execute();
}

export async function obterDemanda(db: Banco, id: string) {
  const demanda = await db
    .selectFrom('demandas as d')
    .leftJoin('empresas as e', 'e.id', 'd.empresa_id')
    .leftJoin('contas as c', 'c.id', 'd.dono_id')
    .leftJoin('saude_atual as s', (j) =>
      j.onRef('s.entidade_id', '=', 'd.empresa_id').on('s.entidade_tipo', '=', 'empresa'),
    )
    .selectAll('d')
    .select([
      'e.nome as empresa_nome',
      'c.nome as dono_nome',
      'c.foto as dono_foto',
      's.score as empresa_score',
      's.faixa as empresa_faixa',
      bloqueada.as('bloqueada'),
    ])
    .where('d.id', '=', id)
    .executeTakeFirst();
  if (!demanda) return null;
  const [eventos, impedimentos] = await Promise.all([
    db
      .selectFrom('demanda_eventos')
      .select(['id', 'tipo', 'texto', 'autor', 'criado_em'])
      .where('demanda_id', '=', id)
      .orderBy('id', 'asc')
      .execute(),
    db
      .selectFrom('demanda_impedimentos as di')
      .innerJoin('impedimentos as i', 'i.id', 'di.impedimento_id')
      .select(['i.id', 'i.titulo', 'i.tipo', 'i.recurso', 'i.status', 'i.criado_em', 'i.resolvido_em'])
      .where('di.demanda_id', '=', id)
      .orderBy('i.criado_em', 'desc')
      .execute(),
  ]);
  return { ...demanda, eventos, impedimentos };
}

export async function demandaCrua(db: Banco, id: string) {
  return db.selectFrom('demandas').selectAll().where('id', '=', id).executeTakeFirst();
}

export async function porOrigem(db: Banco, origem: string, ref: string) {
  return db
    .selectFrom('demandas')
    .selectAll()
    .where('origem', '=', origem as 'manual')
    .where('origem_ref', '=', ref)
    .executeTakeFirst();
}

/** Grava; se a mesma mensagem da origem já virou demanda, não duplica (devolve null). */
export async function inserirDemanda(db: Banco, d: Insertable<DemandasTable>) {
  return db
    .insertInto('demandas')
    .values(d)
    .onConflict((oc) => oc.columns(['origem', 'origem_ref']).doNothing())
    .returningAll()
    .executeTakeFirst();
}

export async function atualizarDemanda(db: Banco, id: string, campos: Updateable<DemandasTable>) {
  return db
    .updateTable('demandas')
    .set({ ...campos, atualizado_em: sql<Date>`now()` })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst();
}

export async function registrarEventos(
  db: Banco,
  eventos: {
    demanda_id: string;
    tipo: 'criada' | 'status' | 'dono' | 'comentario' | 'campo' | 'impedimento';
    texto: string;
    autor: string | null;
  }[],
) {
  if (!eventos.length) return;
  await db.insertInto('demanda_eventos').values(eventos).execute();
}

/** Contadores do menu e do topo do modo Suporte. */
export async function resumo(db: Banco, contaId: string | null) {
  const r = await db
    .selectFrom('demandas as d')
    .select([
      sql<number>`(count(*) filter (where d.status = 'triagem'))::int`.as('triagem'),
      sql<number>`(count(*) filter (where d.status = 'sem_dono'))::int`.as('sem_dono'),
      sql<number>`(count(*) filter (where d.status not in ('triagem', 'concluida', 'descartada') and d.dono_id = ${contaId}))::int`.as(
        'minhas',
      ),
      sql<number>`(count(*) filter (where d.status not in ('concluida', 'descartada') and ${bloqueada}))::int`.as(
        'bloqueadas',
      ),
    ])
    .executeTakeFirstOrThrow();
  const i = await db
    .selectFrom('impedimentos')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('status', '<>', 'resolvido')
    .executeTakeFirstOrThrow();
  return { ...r, impedimentos_abertos: i.n };
}

/** Contas ativas do painel: quem pode ser dono de demanda. */
export async function equipe(db: Banco) {
  return db
    .selectFrom('contas')
    .select(['id', 'nome', 'foto'])
    .where('ativo', '=', true)
    .orderBy('nome')
    .execute();
}

export async function nomeConta(db: Banco, id: string) {
  const c = await db.selectFrom('contas').select(['nome', 'ativo']).where('id', '=', id).executeTakeFirst();
  return c?.ativo ? c.nome : null;
}

export async function nomeEmpresa(db: Banco, id: string) {
  const e = await db.selectFrom('empresas').select('nome').where('id', '=', id).executeTakeFirst();
  return e?.nome ?? null;
}

// ---------------- Impedimentos ----------------

const horasParado = sql<number>`round((extract(epoch from (coalesce(i.resolvido_em, now()) - i.criado_em)) / 3600)::numeric, 1)::float`;

export async function listarImpedimentos(
  db: Banco,
  status: 'abertos' | 'resolvidos' | 'todos',
  limite: number,
) {
  return db
    .selectFrom('impedimentos as i')
    .selectAll('i')
    .select([
      horasParado.as('horas_parado'),
      sql<{ id: string; titulo: string; status: string; empresa_nome: string | null }[]>`coalesce((
        select json_agg(json_build_object('id', d.id, 'titulo', d.titulo, 'status', d.status, 'empresa_nome', e.nome)
                        order by d.criado_em)
        from demanda_impedimentos di
        join demandas d on d.id = di.demanda_id
        left join empresas e on e.id = d.empresa_id
        where di.impedimento_id = i.id
      ), '[]'::json)`.as('demandas'),
    ])
    .$if(status === 'abertos', (q) => q.where('i.status', '<>', 'resolvido'))
    .$if(status === 'resolvidos', (q) => q.where('i.status', '=', 'resolvido'))
    .orderBy(status === 'resolvidos' ? 'i.resolvido_em' : 'i.criado_em', 'desc')
    .limit(limite)
    .execute();
}

export async function impedimentoCru(db: Banco, id: string) {
  return db.selectFrom('impedimentos').selectAll().where('id', '=', id).executeTakeFirst();
}

export async function inserirImpedimento(db: Banco, i: Insertable<ImpedimentosTable>) {
  return db
    .insertInto('impedimentos')
    .values(i)
    .onConflict((oc) => oc.columns(['origem', 'origem_ref']).doNothing())
    .returningAll()
    .executeTakeFirst();
}

export async function impedimentoPorOrigem(db: Banco, origem: string, ref: string) {
  return db
    .selectFrom('impedimentos')
    .selectAll()
    .where('origem', '=', origem as 'manual')
    .where('origem_ref', '=', ref)
    .executeTakeFirst();
}

export async function atualizarImpedimento(db: Banco, id: string, campos: Updateable<ImpedimentosTable>) {
  return db
    .updateTable('impedimentos')
    .set({ ...campos, atualizado_em: sql<Date>`now()` })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst();
}

/** Liga demandas ao impedimento; devolve só as que foram ligadas agora (as que já estavam, ignora). */
export async function vincular(db: Banco, impedimentoId: string, demandaIds: string[]) {
  if (!demandaIds.length) return [];
  const r = await db
    .insertInto('demanda_impedimentos')
    .columns(['demanda_id', 'impedimento_id'])
    .expression((eb) =>
      eb
        .selectFrom('demandas')
        .select(['id', eb.val(impedimentoId).as('impedimento_id')])
        .where('id', 'in', demandaIds),
    )
    .onConflict((oc) => oc.doNothing())
    .returning('demanda_id')
    .execute();
  return r.map((x) => x.demanda_id);
}

export async function desvincular(db: Banco, impedimentoId: string, demandaId: string) {
  const r = await db
    .deleteFrom('demanda_impedimentos')
    .where('impedimento_id', '=', impedimentoId)
    .where('demanda_id', '=', demandaId)
    .executeTakeFirst();
  return Number(r.numDeletedRows) > 0;
}

export async function demandasDoImpedimento(db: Banco, impedimentoId: string) {
  return db
    .selectFrom('demanda_impedimentos as di')
    .innerJoin('demandas as d', 'd.id', 'di.demanda_id')
    .select(['d.id', 'd.dono_id', 'd.status'])
    .where('di.impedimento_id', '=', impedimentoId)
    .execute();
}

/** Números da tela Impedimentos: o que está aberto agora e quanto custou nos últimos 30 dias. */
export async function indicadoresImpedimentos(db: Banco) {
  const agora = await db
    .selectFrom('impedimentos as i')
    .select([
      sql<number>`(count(*) filter (where i.status <> 'resolvido'))::int`.as('abertos'),
      sql<number>`(count(*) filter (where i.status = 'escalado'))::int`.as('escalados'),
      sql<number>`(count(*) filter (where i.criado_em > now() - interval '30 days'))::int`.as('ultimos_30d'),
      sql<number>`coalesce(round(sum(extract(epoch from (coalesce(i.resolvido_em, now()) - greatest(i.criado_em, now() - interval '30 days'))) / 3600)
        filter (where coalesce(i.resolvido_em, now()) > now() - interval '30 days')), 0)::float`.as(
        'horas_30d',
      ),
    ])
    .executeTakeFirstOrThrow();
  const travadas = await db
    .selectFrom('demanda_impedimentos as di')
    .innerJoin('impedimentos as i', 'i.id', 'di.impedimento_id')
    .innerJoin('demandas as d', 'd.id', 'di.demanda_id')
    .select([
      sql<number>`count(distinct d.id)::int`.as('demandas'),
      sql<number>`count(distinct d.empresa_id)::int`.as('empresas'),
    ])
    .where('i.status', '<>', 'resolvido')
    .where('d.status', 'not in', FECHADAS)
    .executeTakeFirstOrThrow();
  return { ...agora, demandas_travadas: travadas.demandas, empresas_afetadas: travadas.empresas };
}

/** O que volta toda hora (90 dias): candidato a resolver de vez, não a abrir mais um chamado. */
export async function recorrencia(db: Banco) {
  const chave = sql<string>`lower(coalesce(nullif(i.recurso, ''), i.titulo))`;
  return db
    .selectFrom('impedimentos as i')
    .leftJoin(
      db
        .selectFrom('demanda_impedimentos')
        .select(['impedimento_id', sql<number>`count(*)::int`.as('n')])
        .groupBy('impedimento_id')
        .as('dc'),
      'dc.impedimento_id',
      'i.id',
    )
    .select([
      sql<string>`min(coalesce(nullif(i.recurso, ''), i.titulo))`.as('recurso'),
      sql<string>`mode() within group (order by i.tipo)`.as('tipo'),
      sql<number>`count(*)::int`.as('vezes'),
      sql<number>`round((sum(extract(epoch from (coalesce(i.resolvido_em, now()) - i.criado_em))) / 3600)::numeric, 1)::float`.as(
        'horas',
      ),
      sql<number>`coalesce(sum(dc.n), 0)::int`.as('demandas'),
      sql<Date>`max(i.criado_em)`.as('ultimo'),
    ])
    .where('i.criado_em', '>', sql<Date>`now() - interval '90 days'`)
    .groupBy(chave)
    .orderBy(sql`count(*)`, 'desc')
    .orderBy(sql`sum(extract(epoch from (coalesce(i.resolvido_em, now()) - i.criado_em)))`, 'desc')
    .limit(15)
    .execute();
}
