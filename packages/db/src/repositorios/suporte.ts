import { sql } from 'kysely';
import type { Insertable, Updateable } from 'kysely';
import type { Banco } from '../conexao';
import type {
  AvisosTable,
  DemandasTable,
  ImpedimentosTable,
  StatusDemanda,
  TipoEventoDemanda,
} from '../tipos';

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

/** Só conta como "em massa" enquanto o problema está aberto. */
const problemaAberto = sql<string | null>`(select p.id from problemas_massa p
  where p.id = d.problema_id and p.status = 'aberto')`;

export async function listarDemandas(db: Banco, f: FiltroDemandas) {
  return (
    db
      .selectFrom('demandas as d')
      .leftJoin('empresas as e', 'e.id', 'd.empresa_id')
      .leftJoin('contas as c', 'c.id', 'd.dono_id')
      .leftJoin('saude_atual as s', (j) =>
        j.onRef('s.entidade_id', '=', 'd.empresa_id').on('s.entidade_tipo', '=', 'empresa'),
      )
      .select([
        'd.id',
        'd.titulo',
        'd.assunto',
        'd.assunto_rotulo',
        problemaAberto.as('problema_id'),
        'd.dsmm_chave',
        'd.dsmm_status',
        'd.dsmm_fase',
        's.faixa as empresa_faixa',
        sql<string | null>`d.contexto->>'resumo'`.as('resumo'),
        sql<string | null>`d.contexto->>'proximo_passo'`.as('proximo_passo'),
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
        sql<string | null>`d.encerrar->>'motivo'`.as('encerrar_motivo'),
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
            eb('d.dsmm_chave', 'ilike', `%${f.q}%`),
            eb('d.solicitante', 'ilike', `%${f.q}%`),
          ]),
        ),
      )
      .orderBy(sql`case d.prioridade when 'critica' then 0 when 'alta' then 1 when 'media' then 2 else 3 end`)
      // mesma prioridade: cliente em risco primeiro
      .orderBy(sql`case s.faixa when 'risco' then 0 when 'atencao' then 1 else 2 end`)
      .orderBy('d.criado_em', 'asc')
      .limit(1000)
      .execute()
  );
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
      'e.customer_id as empresa_customer_id',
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
    tipo: TipoEventoDemanda;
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
  const m = await db
    .selectFrom('problemas_massa')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('status', '=', 'aberto')
    .executeTakeFirstOrThrow();
  const e = await db
    .selectFrom('conversas_espera')
    .select(sql<number>`count(*)::int`.as('n'))
    .where(esperando)
    .executeTakeFirstOrThrow();
  const a = contaId ? (await avisosDaConta(db, contaId)).length : 0;
  return { ...r, impedimentos_abertos: i.n, massa_abertos: m.n, sem_resposta: e.n, avisos: a };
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

// ---------------- Demandas: conversa, DSMM ----------------

/** Demanda ainda aberta do mesmo assunto na mesma conversa (o cliente cobrando de novo não vira outra). */
export async function abertaNaConversa(db: Banco, conversaRef: string, assunto: string) {
  return db
    .selectFrom('demandas')
    .selectAll()
    .where('conversa_ref', '=', conversaRef)
    .where('assunto', '=', assunto)
    .where('status', 'not in', FECHADAS)
    .orderBy('criado_em', 'desc')
    .limit(1)
    .forUpdate()
    .executeTakeFirst();
}

export async function travarDemanda(db: Banco, id: string) {
  return db.selectFrom('demandas').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
}

export async function abertasPorDsmm(db: Banco, chaves: string[]) {
  if (!chaves.length) return [];
  return db
    .selectFrom('demandas as d')
    .leftJoin('empresas as e', 'e.id', 'd.empresa_id')
    .select(['d.id', 'd.titulo', 'd.status', 'd.dono_id', 'd.dsmm_chave', 'd.dsmm_status', 'd.dsmm_fase'])
    .select('e.nome as empresa_nome')
    .where('d.dsmm_chave', 'in', chaves)
    .where('d.status', 'not in', FECHADAS)
    .forUpdate('d')
    .execute();
}

/** DSMMs que vale a pena consultar no Jira: as ligadas a demanda aberta. */
export async function dsmmsAcompanhadas(db: Banco): Promise<string[]> {
  const r = await db
    .selectFrom('demandas')
    .select('dsmm_chave')
    .distinct()
    .where('dsmm_chave', 'is not', null)
    .where('status', 'not in', FECHADAS)
    .execute();
  return r.map((x) => x.dsmm_chave as string);
}

/** Quem precisa de retorno quando a DSMM fecha: empresas das demandas e dos tickets ligados a ela. */
export async function empresasDaDsmm(db: Banco, chave: string): Promise<string[]> {
  const r = await sql<{ nome: string }>`
    select distinct e.nome from empresas e
    where e.id in (select empresa_id from demandas where dsmm_chave = ${chave} and status <> 'descartada')
       or e.id in (select empresa_id from ticket_empresas where chave = ${chave})
    order by e.nome`.execute(db);
  return r.rows.map((x) => x.nome);
}

/** Tickets abertos da empresa (SUP e DSMM), para ver antes de abrir outro. */
export async function ticketsDaEmpresa(db: Banco, empresaId: string) {
  return db
    .selectFrom('ticket_empresas as te')
    .innerJoin('tickets as t', 't.chave', 'te.chave')
    .select(['t.chave', 't.resumo', 't.area', 't.status_jira', 't.prioridade', 't.criado_em'])
    .where('te.empresa_id', '=', empresaId)
    .where('t.status', 'in', ['aberto', 'aguardando_cliente'])
    .orderBy('t.criado_em', 'desc')
    .limit(8)
    .execute();
}

/** DSMMs com palavras em comum com o texto (busca em português, sem extensão no banco). */
export async function dsmmsParecidas(db: Banco, texto: string) {
  const r = await sql<{ chave: string; resumo: string; status_jira: string | null; status: string }>`
    with alvo as (
      select array_agg(lexeme) as termos, count(*) as n
      from unnest(to_tsvector('portuguese', ${texto}))
    ), busca as (
      select to_tsquery('simple', string_agg(quote_literal(termo), ' | ')) as q, max(n) as n
      from alvo, unnest(termos) as termo
    )
    select t.chave, t.resumo, t.status_jira, t.status
    from tickets t, busca b
    cross join lateral (
      select count(*) as comuns from unnest(to_tsvector('portuguese', t.resumo)) l
      where l.lexeme in (select unnest(termos) from alvo)
    ) c
    where t.area = 'dev' and t.resumo is not null and b.q is not null
      and to_tsvector('portuguese', t.resumo) @@ b.q
      and c.comuns >= least(2, b.n)
    order by c.comuns desc, t.criado_em desc
    limit 5`.execute(db);
  return r.rows;
}

// ---------------- Sem resposta ----------------

const esperando = sql<boolean>`esperando_desde is not null and dispensada_msg is distinct from ultima_msg_ref`;

export interface ConversaSemResposta {
  conversa_ref: string;
  nome: string | null;
  empresa_id: string | null;
  empresa_nome: string | null;
  empresa_faixa: string | null;
  link: string | null;
  esperando_desde: Date | null;
  autor: string | null;
  trecho: string | null;
  demanda_id: string | null;
}

export interface ConversaEncerrada {
  conversa_ref: string;
  nome: string | null;
  empresa_nome: string | null;
  link: string | null;
  autor: string | null;
  trecho: string | null;
  encerrada_em: Date | null;
  encerrada_motivo: string | null;
  encerrada_texto: string | null;
}
/** Quem tirou de Sem resposta, quando não foi uma pessoa. */
const ROTINA = 'rotina';

export async function semResposta(db: Banco): Promise<{
  atualizado_em: Date | null;
  conversas: ConversaSemResposta[];
  encerradas: ConversaEncerrada[];
}> {
  const [conversas, rotina, encerradas] = await Promise.all([
    db
      .selectFrom('conversas_espera')
      .leftJoin('empresas as e', 'e.id', 'conversas_espera.empresa_id')
      .leftJoin('saude_atual as s', (j) =>
        j.onRef('s.entidade_id', '=', 'conversas_espera.empresa_id').on('s.entidade_tipo', '=', 'empresa'),
      )
      .select([
        'conversa_ref',
        'conversas_espera.nome',
        'conversas_espera.empresa_id',
        'e.nome as empresa_nome',
        's.faixa as empresa_faixa',
        'link',
        'esperando_desde',
        'autor',
        'trecho',
        sql<string | null>`(select d.id from demandas d where d.conversa_ref = conversas_espera.conversa_ref
          and d.status not in ('concluida', 'descartada') order by d.criado_em desc limit 1)`.as(
          'demanda_id',
        ),
      ])
      .where(esperando)
      .orderBy('esperando_desde', 'asc')
      .limit(300)
      .execute(),
    db.selectFrom('suporte_rotina').select('ultima_foto').executeTakeFirst(),
    db
      .selectFrom('conversas_espera')
      .leftJoin('empresas as e', 'e.id', 'conversas_espera.empresa_id')
      .select([
        'conversa_ref',
        'conversas_espera.nome',
        'e.nome as empresa_nome',
        'link',
        'autor',
        'trecho',
        'encerrada_em',
        'encerrada_motivo',
        'encerrada_texto',
      ])
      .where('dispensada_por', '=', ROTINA)
      .whereRef('dispensada_msg', '=', 'ultima_msg_ref')
      .where('esperando_desde', 'is not', null)
      .where('encerrada_em', '>', sql<Date>`now() - interval '7 days'`)
      .orderBy('encerrada_em', 'desc')
      .limit(200)
      .execute(),
  ]);
  return { atualizado_em: rotina?.ultima_foto ?? null, conversas, encerradas };
}

export async function gravarFoto(
  db: Banco,
  conversas: {
    conversa_ref: string;
    nome: string | null;
    jid: string | null;
    link?: string | null;
    ultima_msg_ref: string;
    ultima_em: string;
    esperando_desde: string | null;
    autor: string | null;
    trecho: string | null;
  }[],
) {
  if (conversas.length)
    await sql`
      insert into conversas_espera (conversa_ref, nome, empresa_id, link, ultima_msg_ref, ultima_em, esperando_desde, autor, trecho)
      select distinct on (x.conversa_ref) x.conversa_ref, x.nome, coalesce(g.empresa_id, u.empresa_id), x.link,
             x.ultima_msg_ref, x.ultima_em, x.esperando_desde, x.autor, x.trecho
      from jsonb_to_recordset(${JSON.stringify(conversas)}::jsonb) as x(conversa_ref text, nome text, jid text, link text,
             ultima_msg_ref text, ultima_em timestamptz, esperando_desde timestamptz, autor text, trecho text)
      left join grupos g on g.jid = x.jid
      left join usuarios u on u.telefone = x.jid
      order by x.conversa_ref, x.ultima_em desc
      on conflict (conversa_ref) do update set
        nome = coalesce(excluded.nome, conversas_espera.nome),
        empresa_id = coalesce(excluded.empresa_id, conversas_espera.empresa_id),
        link = coalesce(excluded.link, conversas_espera.link),
        ultima_msg_ref = excluded.ultima_msg_ref, ultima_em = excluded.ultima_em,
        esperando_desde = excluded.esperando_desde, autor = excluded.autor, trecho = excluded.trecho,
        atualizado_em = now()
      where excluded.ultima_em >= conversas_espera.ultima_em`.execute(db);
  await db.updateTable('suporte_rotina').set({ ultima_foto: new Date() }).execute();
}

export async function conversa(db: Banco, ref: string) {
  return db.selectFrom('conversas_espera').selectAll().where('conversa_ref', '=', ref).executeTakeFirst();
}

export async function dispensarConversa(db: Banco, ref: string, por: string) {
  const r = await db
    .updateTable('conversas_espera')
    .set({ dispensada_msg: sql`ultima_msg_ref`, dispensada_por: por })
    .where('conversa_ref', '=', ref)
    .executeTakeFirst();
  return Number(r.numUpdatedRows) > 0;
}

// ---------------- Encerramento ----------------

/** Tudo que está parado e pode já ter acabado. A que espera DSMM fica de fora: quem fecha é o Jira. */
export async function entradaDaRevisao(db: Banco) {
  const [equipe, conversas, demandas] = await Promise.all([
    db.selectFrom('equipe_interna').select('telefone').execute(),
    db
      .selectFrom('conversas_espera')
      .select(['conversa_ref', 'nome', 'ultima_msg_ref', 'esperando_desde'])
      .where(esperando)
      .where(sql<boolean>`reaberta_msg is distinct from ultima_msg_ref`)
      .orderBy('esperando_desde', 'asc')
      .limit(500)
      .execute(),
    db
      .selectFrom('demandas as d')
      .leftJoin('conversas_espera as c', 'c.conversa_ref', 'd.conversa_ref')
      .select([
        'd.id',
        'd.conversa_ref',
        'c.nome',
        'd.titulo',
        'd.status',
        'd.criado_em',
        sql<string | null>`d.contexto->>'resumo'`.as('resumo'),
        sql<string | null>`d.contexto->>'proximo_passo'`.as('proximo_passo'),
        sql<{ quando: string }[] | null>`d.contexto->'trechos'`.as('trechos'),
      ])
      .where('d.conversa_ref', 'is not', null)
      .where('d.dsmm_chave', 'is', null)
      .where('d.status', 'in', ['triagem', 'sem_dono', 'em_andamento', 'aguardando_cliente'])
      .orderBy('d.criado_em', 'asc')
      .limit(500)
      .execute(),
  ]);
  return { equipe_telefones: equipe.map((e) => e.telefone), conversas, demandas };
}

/** Só encerra se não chegou mensagem nova depois da que a rotina leu. Devolve quantas saíram da lista. */
export async function encerrarConversas(
  db: Banco,
  itens: {
    conversa_ref: string;
    ultima_msg_ref: string | null;
    ultima_em: string | null;
    motivo: string;
    texto: string;
  }[],
) {
  let n = 0;
  for (const i of itens) {
    const r = await db
      .updateTable('conversas_espera')
      .set({
        ...(i.ultima_msg_ref ? { ultima_msg_ref: i.ultima_msg_ref } : {}),
        ...(i.ultima_em ? { ultima_em: new Date(i.ultima_em) } : {}),
        dispensada_msg: i.ultima_msg_ref ?? sql`ultima_msg_ref`,
        dispensada_por: ROTINA,
        encerrada_em: new Date(),
        encerrada_motivo: i.motivo,
        encerrada_texto: i.texto,
      })
      .where('conversa_ref', '=', i.conversa_ref)
      .where(esperando)
      .where(sql<boolean>`reaberta_msg is distinct from ultima_msg_ref`)
      .$if(!!i.ultima_em, (q) => q.where('ultima_em', '<=', new Date(i.ultima_em as string)))
      .executeTakeFirst();
    n += Number(r.numUpdatedRows);
  }
  return n;
}

export async function reabrirConversa(db: Banco, ref: string) {
  const r = await db
    .updateTable('conversas_espera')
    .set({ dispensada_msg: null, dispensada_por: null, reaberta_msg: sql`ultima_msg_ref` })
    .where('conversa_ref', '=', ref)
    .executeTakeFirst();
  return Number(r.numUpdatedRows) > 0;
}

export async function marcarRevisao(db: Banco) {
  await db.updateTable('suporte_rotina').set({ revisao_em: new Date() }).execute();
}
export async function pedirRevisao(db: Banco) {
  await db.updateTable('suporte_rotina').set({ revisao_pedido_em: new Date() }).execute();
}

/** O que a rotina do grok-servidor precisa saber antes de ler as conversas. */
export async function entradaDaRotina(db: Banco) {
  const [equipe, assuntos, abertas, contextos] = await Promise.all([
    db.selectFrom('equipe_interna').select('telefone').execute(),
    db
      .selectFrom('demandas')
      .select([
        'assunto',
        sql<string | null>`max(assunto_rotulo)`.as('rotulo'),
        sql<number>`count(*)::int`.as('vezes'),
      ])
      .where('assunto', 'is not', null)
      .where('criado_em', '>', sql<Date>`now() - interval '30 days'`)
      .groupBy('assunto')
      .orderBy(sql`count(*)`, 'desc')
      .limit(80)
      .execute(),
    db
      .selectFrom('demandas')
      .select(['conversa_ref', 'titulo', 'assunto'])
      .where('conversa_ref', 'is not', null)
      .where('status', 'not in', FECHADAS)
      .orderBy('criado_em', 'desc')
      .limit(500)
      .execute(),
    // o painel espera o contexto destas; poucas por rodada para não estourar o tempo do Grok
    db
      .selectFrom('demandas')
      .select(['id', 'conversa_ref', 'titulo', 'assunto', sql<unknown>`contexto->'trechos'`.as('trechos')])
      .where('contexto_pedido_em', 'is not', null)
      .where('conversa_ref', 'is not', null)
      .where('status', 'not in', FECHADAS)
      .orderBy('contexto_pedido_em', 'asc')
      .limit(5)
      .execute(),
  ]);
  return {
    equipe_telefones: equipe.map((e) => e.telefone),
    assuntos,
    demandas_abertas: abertas,
    contextos_pedidos: contextos,
  };
}

// ---------------- Problema em massa ----------------

/** Uma avaliação por assunto de cada vez: duas demandas chegando juntas não criam dois problemas. */
export async function travarAssunto(db: Banco, assunto: string) {
  await sql`select pg_advisory_xact_lock(hashtext(${`massa:${assunto}`}))`.execute(db);
}

export async function massaAberta(db: Banco, assunto: string) {
  return db
    .selectFrom('problemas_massa')
    .selectAll()
    .where('assunto', '=', assunto)
    .where('status', '=', 'aberto')
    .executeTakeFirst();
}

/** Assunto de um arquivado que foi vinculado a outro problema: o assunto do principal, onde ele passa a contar. */
export async function assuntoPrincipal(db: Banco, assunto: string): Promise<string | null> {
  const r = await db
    .selectFrom('problemas_massa as v')
    .innerJoin('problemas_massa as p', 'p.id', 'v.vinculado_a')
    .select('p.assunto')
    .where('v.assunto', '=', assunto)
    .where('p.status', '<>', 'descartado')
    .executeTakeFirst();
  return r?.assunto ?? null;
}

/** Os assuntos que contam juntos: o do principal e os vinculados a ele. */
export async function assuntosJuntos(db: Banco, principal: string): Promise<string[]> {
  const r = await db
    .selectFrom('problemas_massa as v')
    .innerJoin('problemas_massa as p', 'p.id', 'v.vinculado_a')
    .select('v.assunto')
    .where('p.assunto', '=', principal)
    .execute();
  return [...new Set([principal, ...r.map((x) => x.assunto)])];
}

/** Um nível só: os vinculados a `id` passam para `principal` (null = voltam a contar sozinhos). */
export async function passarVinculos(db: Banco, id: string, principal: string | null) {
  await db
    .updateTable('problemas_massa')
    .set({ vinculado_a: principal })
    .where('vinculado_a', '=', id)
    .execute();
}

/** O que já aconteceu com o assunto: descartado não conta mais; arquivado reabre se voltar. */
export async function massaFechada(db: Banco, assunto: string) {
  const r = await db
    .selectFrom('problemas_massa')
    .select(['id', 'status', 'rotulo', 'voltas'])
    .where('assunto', '=', assunto)
    .where('status', '<>', 'aberto')
    .orderBy('resolvido_em', sql`desc nulls last`)
    .execute();
  return {
    descartado: r.some((p) => p.status === 'descartado'),
    arquivado: r.find((p) => p.status === 'arquivado'),
  };
}

export async function demandasDoDia(db: Banco, assuntos: string[]) {
  return db
    .selectFrom('demandas')
    .select(['id', 'empresa_id', 'problema_id', 'assunto', 'assunto_rotulo'])
    .where('assunto', 'in', assuntos)
    .where('status', '<>', 'descartada')
    .where(
      sql<boolean>`(criado_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date`,
    )
    .execute();
}

export async function criarMassa(
  db: Banco,
  p: { assunto: string; rotulo: string; nivel: 'possivel' | 'massa' },
) {
  return db.insertInto('problemas_massa').values(p).returningAll().executeTakeFirstOrThrow();
}

export async function atualizarMassa(
  db: Banco,
  id: string,
  campos: {
    nivel?: 'possivel' | 'massa';
    status?: 'aberto' | 'arquivado' | 'descartado';
    dsmm_chave?: string | null;
    resolvido_em?: Date | null;
    resolvido_por?: string | null;
    dono_id?: string | null;
    observacao?: string | null;
    voltas?: number;
    voltou_em?: Date;
    vinculado_a?: string | null;
  },
) {
  return db.updateTable('problemas_massa').set(campos).where('id', '=', id).returningAll().executeTakeFirst();
}

export async function massaCrua(db: Banco, id: string) {
  return db.selectFrom('problemas_massa').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
}

export async function ligarAMassa(db: Banco, problemaId: string, demandaIds: string[]) {
  if (!demandaIds.length) return;
  await db.updateTable('demandas').set({ problema_id: problemaId }).where('id', 'in', demandaIds).execute();
}

export async function demandasDaMassa(db: Banco, problemaId: string) {
  return db
    .selectFrom('demandas')
    .select(['id', 'status', 'dono_id'])
    .where('problema_id', '=', problemaId)
    .where('status', 'not in', FECHADAS)
    .execute();
}

export async function listarMassa(db: Banco) {
  return db
    .selectFrom('problemas_massa as p')
    .leftJoin('contas as dono', 'dono.id', 'p.dono_id')
    .selectAll('p')
    .select([
      'dono.nome as dono_nome',
      // do mesmo assunto, chegaram depois de arquivar e ainda não passaram do limite
      sql<{ demandas: number; empresas: number }>`(select json_build_object(
          'demandas', count(*), 'empresas', count(distinct n.empresa_id)) from demandas n
        where (n.assunto = p.assunto or n.assunto in (select v.assunto from problemas_massa v where v.vinculado_a = p.id)) and n.criado_em > p.resolvido_em and n.problema_id is distinct from p.id
          and n.status <> 'descartada')`.as('depois'),
    ])
    .select(
      sql<
        {
          id: string;
          titulo: string;
          status: StatusDemanda;
          empresa_nome: string | null;
          empresa_id: string | null;
          dono_nome: string | null;
          prioridade: string;
          resumo: string | null;
          criado_em: string;
        }[]
      >`coalesce((
        select json_agg(json_build_object('id', d.id, 'titulo', d.titulo, 'status', d.status,
                        'empresa_nome', e.nome, 'empresa_id', d.empresa_id, 'dono_nome', c.nome, 'prioridade', d.prioridade,
                        'resumo', left(d.contexto->>'resumo', 240), 'criado_em', d.criado_em) order by d.criado_em)
        from demandas d
        left join empresas e on e.id = d.empresa_id
        left join contas c on c.id = d.dono_id
        where d.problema_id = p.id and d.status <> 'descartada'
      ), '[]'::json)`.as('demandas'),
    )
    .where((eb) =>
      eb.or([
        eb('p.status', '=', 'aberto'),
        eb('p.status', '=', 'descartado'),
        eb('p.resolvido_em', '>', sql<Date>`now() - interval '90 days'`),
        // principal ou vinculado não some da tela pela idade
        eb('p.vinculado_a', 'is not', null),
        sql<boolean>`exists (select 1 from problemas_massa v where v.vinculado_a = p.id)`,
      ]),
    )
    .orderBy('p.status', 'asc')
    .orderBy('p.nivel', 'asc')
    .orderBy('p.criado_em', 'desc')
    .execute();
}

/** As demandas do problema com o que a DSMM precisa. */
export async function demandasParaDsmm(db: Banco, problemaId: string) {
  return db
    .selectFrom('demandas as d')
    .leftJoin('empresas as e', 'e.id', 'd.empresa_id')
    .select([
      'd.id',
      'd.titulo',
      'd.prioridade',
      'd.ticket_chave',
      'd.contexto',
      'd.empresa_id',
      'e.nome as empresa_nome',
      'e.customer_id',
    ])
    .where('d.problema_id', '=', problemaId)
    .where('d.status', '<>', 'descartada')
    .orderBy('d.criado_em')
    .execute();
}

/** Demandas abertas sobre as URs da empresa, para não criar outra igual. */
export async function demandasDaRegistradora(db: Banco, empresaId: string) {
  return db
    .selectFrom('demandas as d')
    .leftJoin('contas as c', 'c.id', 'd.dono_id')
    .select(['d.id', 'd.titulo', 'd.status', 'd.criado_em', 'c.nome as dono_nome'])
    .where('d.empresa_id', '=', empresaId)
    .where((eb) =>
      eb.or([eb('d.assunto', 'like', 'registradora-%'), eb('d.titulo', 'like', 'Registradora%')]),
    )
    .where('d.status', 'not in', FECHADAS)
    .orderBy('d.criado_em', 'desc')
    .execute();
}

// ---------------- Meu dia ----------------

/** O que a tela Meu dia mostra além das listas que já existem. */
export async function meuDia(db: Banco, conta: { id: string; nome: string }) {
  const hojeSp = sql`(now() at time zone 'America/Sao_Paulo')::date`;
  const dia = (c: string) => sql`(${sql.ref(c)} at time zone 'America/Sao_Paulo')::date`;
  const [numeros, mudou, time, clientes] = await Promise.all([
    db
      .selectFrom('demandas as d')
      .select([
        sql<number>`(count(*) filter (where d.dono_id = ${conta.id} and ${dia('d.concluida_em')} = ${hojeSp}))::int`.as(
          'conclui_hoje',
        ),
        sql<number>`(count(*) filter (where d.dono_id = ${conta.id} and d.concluida_em > now() - interval '7 days'))::int`.as(
          'conclui_semana',
        ),
        sql<number>`(count(*) filter (where ${dia('d.concluida_em')} = ${hojeSp}))::int`.as('time_hoje'),
        sql<number>`(count(*) filter (where ${dia('d.criado_em')} = ${hojeSp}))::int`.as('novas_hoje'),
      ])
      .where((eb) =>
        eb.or([
          eb('d.criado_em', '>', sql<Date>`now() - interval '8 days'`),
          eb('d.concluida_em', '>', sql<Date>`now() - interval '8 days'`),
        ]),
      )
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('demanda_eventos as v')
      .innerJoin('demandas as d', 'd.id', 'v.demanda_id')
      .select(['v.id', 'v.tipo', 'v.texto', 'v.autor', 'v.criado_em', 'd.id as demanda_id', 'd.titulo'])
      .where('d.dono_id', '=', conta.id)
      .where('d.status', 'not in', FECHADAS)
      .where('v.autor', 'is distinct from', conta.nome)
      .where('v.criado_em', '>', sql<Date>`now() - interval '3 days'`)
      .where('v.tipo', '<>', 'criada')
      .orderBy('v.criado_em', 'desc')
      .limit(8)
      .execute(),
    db
      .selectFrom('contas as c')
      .innerJoin('demandas as d', 'd.dono_id', 'c.id')
      .select([
        'c.id',
        'c.nome',
        'c.foto',
        sql<number>`(count(*) filter (where d.status = 'em_andamento'))::int`.as('em_andamento'),
        sql<number>`(count(*) filter (where d.status in ('aguardando_cliente', 'aguardando_dev')))::int`.as(
          'aguardando',
        ),
        sql<number>`(count(*) filter (where d.prazo_em < now()))::int`.as('vencidas'),
      ])
      .where('d.status', 'not in', FECHADAS)
      .groupBy('c.id')
      .orderBy(sql`count(*) desc`)
      .execute(),
    sql<{
      id: string;
      nome: string;
      score: number | null;
      faixa: string;
      demandas: number;
      sem_resposta: number;
      minhas: number;
    }>`
      select * from (
        select e.id, e.nome, s.score, s.faixa,
          (select count(*)::int from demandas d where d.empresa_id = e.id and d.status not in ('concluida', 'descartada')) as demandas,
          (select count(*)::int from demandas d where d.empresa_id = e.id and d.dono_id = ${conta.id}
            and d.status not in ('concluida', 'descartada')) as minhas,
          (select count(*)::int from conversas_espera where empresa_id = e.id and ${esperando}) as sem_resposta
        from empresas e join saude_atual s on s.entidade_id = e.id and s.entidade_tipo = 'empresa'
        where e.ativo and not e.oculta and not e.interna and s.faixa in ('risco', 'atencao')
      ) x where demandas + sem_resposta > 0
      order by (minhas > 0) desc, score asc nulls last limit 6`.execute(db),
  ]);
  return { ...numeros, mudou, time, clientes: clientes.rows };
}

// ---------------- Avisos ----------------

export async function criarAvisos(db: Banco, avisos: Insertable<AvisosTable>[]) {
  if (avisos.length) await db.insertInto('avisos').values(avisos).execute();
}

/** Avisos não lidos da pessoa (os dela e os do time), dos últimos 14 dias. */
export async function avisosDaConta(db: Banco, contaId: string) {
  return db
    .selectFrom('avisos as a')
    .select(['a.id', 'a.tipo', 'a.titulo', 'a.texto', 'a.demanda_id', 'a.problema_id', 'a.criado_em'])
    .where('a.criado_em', '>', sql<Date>`now() - interval '14 days'`)
    .where((eb) => eb.or([eb('a.conta_id', 'is', null), eb('a.conta_id', '=', contaId)]))
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('avisos_lidos as l')
            .select('l.aviso_id')
            .whereRef('l.aviso_id', '=', 'a.id')
            .where('l.conta_id', '=', contaId),
        ),
      ),
    )
    .orderBy('a.criado_em', 'desc')
    .limit(100)
    .execute();
}

export async function lerAvisos(db: Banco, contaId: string, ids: number[]) {
  await db
    .insertInto('avisos_lidos')
    .columns(['aviso_id', 'conta_id'])
    .expression((eb) =>
      eb
        .selectFrom('avisos')
        .select(['id', eb.val(contaId).as('conta_id')])
        .where('id', 'in', ids)
        .where((e) => e.or([e('conta_id', 'is', null), e('conta_id', '=', contaId)])),
    )
    .onConflict((oc) => oc.doNothing())
    .execute();
}

// ---------------- Rotinas ----------------

export async function estadoRotinas(db: Banco) {
  return db
    .selectFrom('suporte_rotina')
    .select(['ultima_foto', 'dsmm_lida_em', 'dsmm_erro', 'pedido_em', 'revisao_em', 'revisao_pedido_em'])
    .executeTakeFirstOrThrow();
}

/** Fim de uma leitura de DSMM. Devolve o erro que estava antes, para só registrar no log quando muda. */
export async function marcarLeituraDsmm(db: Banco, erro: string | null, respondeu: boolean) {
  const antes = await estadoRotinas(db);
  await db
    .updateTable('suporte_rotina')
    .set({ dsmm_erro: erro, ...(respondeu ? { dsmm_lida_em: new Date() } : {}) })
    .execute();
  return antes.dsmm_erro;
}
