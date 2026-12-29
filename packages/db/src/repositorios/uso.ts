import {
  type CredencialRegistradora,
  type LojasRegistradora,
  type RegrasUso,
  lerRegrasUso,
} from '@saude/contracts';
import { sql } from 'kysely';
import type { Banco } from '../conexao';

export interface UsoDoMes {
  transacoes: number | null;
  urs: number | null;
}

/** Empresas que contam na carteira: ativas e que não são da própria MovingPay. */
export async function carteira(db: Banco) {
  return db
    .selectFrom('empresas')
    .select(['id', 'nome', 'customer_id'])
    .where('ativo', '=', true)
    .where('interna', '=', false)
    .orderBy('nome')
    .execute();
}

/**
 * Uso por empresa e mês, a partir de `desdeMes` (YYYY-MM). Transações que só vieram com o TPV também valem.
 */
export async function usoPorMes(db: Banco, desdeMes: string) {
  const r = await sql<{ empresa_id: string; mes: string; transacoes: number | null; urs: number | null }>`
    SELECT coalesce(u.empresa_id, t.empresa_id) AS empresa_id,
           to_char(coalesce(u.mes, t.mes), 'YYYY-MM') AS mes,
           coalesce(u.transacoes, t.transacoes) AS transacoes,
           CASE WHEN e.nao_usa_ur THEN NULL ELSE u.urs END AS urs
      FROM uso_mensal u
      FULL JOIN tpv_mensal t ON t.empresa_id = u.empresa_id AND t.mes = u.mes
      JOIN empresas e ON e.id = coalesce(u.empresa_id, t.empresa_id)
     WHERE coalesce(u.mes, t.mes) >= ${`${desdeMes}-01`}::date`.execute(db);
  const m = new Map<string, Map<string, UsoDoMes>>();
  for (const l of r.rows) {
    const x = m.get(l.empresa_id) ?? new Map<string, UsoDoMes>();
    x.set(l.mes, { transacoes: l.transacoes, urs: l.urs });
    m.set(l.empresa_id, x);
  }
  return m;
}

/** Grava o mês de cada empresa; o que não veio (transações ou URs) fica como estava. */
export async function gravarUso(
  db: Banco,
  linhas: { empresa_id: string; mes: string; transacoes: number | null; urs: number | null }[],
  fonte: string,
) {
  for (let i = 0; i < linhas.length; i += 1000)
    await db
      .insertInto('uso_mensal')
      .values(linhas.slice(i, i + 1000).map((l) => ({ ...l, mes: `${l.mes}-01`, fonte })))
      .onConflict((oc) =>
        oc.columns(['empresa_id', 'mes']).doUpdateSet({
          transacoes: sql`coalesce(excluded.transacoes, uso_mensal.transacoes)`,
          urs: sql`coalesce(excluded.urs, uso_mensal.urs)`,
          fonte: sql`excluded.fonte`,
          atualizado_em: new Date(),
        }),
      )
      .execute();
}

// ---------------- Regras e exceções ----------------

export async function regras(db: Banco): Promise<RegrasUso & { por: string | null; em: Date | null }> {
  const r = await db.selectFrom('uso_config').selectAll().executeTakeFirst();
  return { ...lerRegrasUso(r?.regras), por: r?.atualizado_por ?? null, em: r?.atualizado_em ?? null };
}

export async function salvarRegras(db: Banco, r: RegrasUso, por: string) {
  await db
    .updateTable('uso_config')
    .set({ regras: JSON.stringify(r), atualizado_por: por, atualizado_em: new Date() })
    .execute();
}

export async function excecoes(db: Banco, hoje: string) {
  const r = await db
    .selectFrom('uso_excecoes as x')
    .innerJoin('empresas as e', 'e.id', 'x.empresa_id')
    .select([
      'x.empresa_id',
      'e.nome as empresa_nome',
      'x.letra',
      'x.motivo',
      'x.valido_ate',
      'x.criado_por',
      'x.criado_em',
    ])
    .orderBy('e.nome')
    .execute();
  return r.map((x) => ({ ...x, vencida: x.valido_ate !== null && x.valido_ate < hoje }));
}

export async function salvarExcecao(
  db: Banco,
  x: { empresa_id: string; letra: string; motivo: string; valido_ate: string | null; criado_por: string },
) {
  await db
    .insertInto('uso_excecoes')
    .values(x)
    .onConflict((oc) =>
      oc.column('empresa_id').doUpdateSet((eb) => ({
        letra: eb.ref('excluded.letra'),
        motivo: eb.ref('excluded.motivo'),
        valido_ate: eb.ref('excluded.valido_ate'),
        criado_por: eb.ref('excluded.criado_por'),
        criado_em: new Date(),
      })),
    )
    .execute();
}

export async function removerExcecao(db: Banco, empresaId: string) {
  const r = await db.deleteFrom('uso_excecoes').where('empresa_id', '=', empresaId).executeTakeFirst();
  return Number(r.numDeletedRows) > 0;
}

export async function configScoreAtiva(db: Banco): Promise<unknown> {
  const r = await db.selectFrom('config_score').select('config').where('ativa', '=', true).executeTakeFirst();
  return r?.config ?? null;
}

/** Regras do score: cria uma versão nova e a deixa ativa. As antigas ficam para o histórico. */
export async function salvarConfigScore(db: Banco, versao: string, config: unknown, por: string) {
  await db.transaction().execute(async (trx) => {
    await trx.updateTable('config_score').set({ ativa: false }).where('ativa', '=', true).execute();
    await trx
      .insertInto('config_score')
      .values({ versao, config: JSON.stringify(config), ativa: true, criada_por: por })
      .execute();
  });
}

export async function historicoConfigScore(db: Banco, limite = 5) {
  return db
    .selectFrom('config_score')
    .select(['versao', 'criada_por', 'criada_em', 'ativa'])
    .orderBy('criada_em', 'desc')
    .limit(limite)
    .execute();
}

// ---------------- Registradora ----------------

export interface MotivoDaRegistradora {
  codigo: string;
  urs: number;
  desde: string;
}
export interface RegistradoraDaEmpresa {
  registradoras: string[];
  credencial: CredencialRegistradora;
  ultima_ur: Date | null;
  lido_em: Date;
  /** Dos últimos 8 dias, como a rotina mandava antes. Só vale para quem ainda não tem `paradasPorDia`. */
  motivos: MotivoDaRegistradora[];
  /** Vazio = a rotina ainda não mandou o detalhe por dia. */
  paradasPorDia: { dia: string; codigo: string; urs: number }[];
  temDetalhe: boolean;
  lojas: LojasRegistradora[];
  referencias: string[];
  dias: {
    dia: string;
    parcelas: number | null;
    parcelasComUr: number | null;
    urs: number;
    aceitas: number;
  }[];
}

export async function gravarRegistradora(
  db: Banco,
  itens: {
    empresa_id: string;
    registradora: string;
    credencial: CredencialRegistradora;
    ultima_ur: string | null;
    motivos: MotivoDaRegistradora[];
    lojas: LojasRegistradora[];
    referencias: string[];
    dias: {
      dia: string;
      parcelas: number | null;
      parcelas_com_ur: number | null;
      urs: number;
      aceitas: number;
      detalhe?: { motivo: string; bandeira: string; urs: number }[];
    }[];
  }[],
) {
  await db.transaction().execute(async (trx) => {
    for (const i of itens) {
      const s = {
        credencial: i.credencial,
        ultima_ur: i.ultima_ur ? new Date(i.ultima_ur) : null,
        motivos: JSON.stringify(i.motivos),
        lojas: JSON.stringify(i.lojas),
        referencias: JSON.stringify(i.referencias),
        lido_em: new Date(),
      };
      await trx
        .insertInto('registradora_situacao')
        .values({ empresa_id: i.empresa_id, registradora: i.registradora, ...s })
        .onConflict((oc) =>
          oc.columns(['empresa_id', 'registradora']).doUpdateSet({
            ...s,
            ultima_ur: sql`coalesce(excluded.ultima_ur, registradora_situacao.ultima_ur)`,
          }),
        )
        .execute();
      if (!i.dias.length) continue;
      await trx
        .insertInto('registradora_dias')
        .values(
          i.dias.map(({ detalhe, ...d }) => ({
            empresa_id: i.empresa_id,
            registradora: i.registradora,
            ...d,
          })),
        )
        .onConflict((oc) =>
          oc.columns(['empresa_id', 'registradora', 'dia']).doUpdateSet({
            // rodada sem o MySQL não apaga a cobertura já lida
            parcelas: sql`coalesce(excluded.parcelas, registradora_dias.parcelas)`,
            parcelas_com_ur: sql`coalesce(excluded.parcelas_com_ur, registradora_dias.parcelas_com_ur)`,
            urs: sql`excluded.urs`,
            aceitas: sql`excluded.aceitas`,
          }),
        )
        .execute();
      const comDetalhe = i.dias.filter((d) => d.detalhe);
      if (!comDetalhe.length) continue;
      await trx
        .deleteFrom('registradora_detalhes')
        .where('empresa_id', '=', i.empresa_id)
        .where('registradora', '=', i.registradora)
        .where(
          'dia',
          'in',
          comDetalhe.map((d) => d.dia),
        )
        .execute();
      const linhas = comDetalhe.flatMap((d) =>
        (d.detalhe ?? []).map((x) => ({
          empresa_id: i.empresa_id,
          registradora: i.registradora,
          dia: d.dia,
          ...x,
        })),
      );
      for (let k = 0; k < linhas.length; k += 1000)
        await trx
          .insertInto('registradora_detalhes')
          .values(linhas.slice(k, k + 1000))
          .execute();
    }
  });
}

/** A registradora de cada empresa nos últimos dias. Quem usa mais de uma tem os números somados. Sem quem não usa UR. */
export async function registradora(db: Banco, desde: string, empresaIds?: string[]) {
  const r = new Map<string, RegistradoraDaEmpresa>();
  if (empresaIds && !empresaIds.length) return r;
  const [situacoes, dias, detalhes] = await Promise.all([
    db
      .selectFrom('registradora_situacao')
      .selectAll()
      .where((eb) =>
        eb('empresa_id', 'not in', eb.selectFrom('empresas').select('id').where('nao_usa_ur', '=', true)),
      )
      .$if(!!empresaIds, (q) => q.where('empresa_id', 'in', empresaIds as string[]))
      .orderBy('registradora')
      .execute(),
    db
      .selectFrom('registradora_dias')
      .select((eb) => [
        'empresa_id',
        'dia',
        sql<number | null>`sum(parcelas)::int`.as('parcelas'),
        sql<number | null>`sum(parcelas_com_ur)::int`.as('com_ur'),
        sql<number>`sum(urs)::int`.as('urs'),
        eb.fn.sum<number>('aceitas').as('aceitas'),
      ])
      .where('dia', '>=', desde)
      .$if(!!empresaIds, (q) => q.where('empresa_id', 'in', empresaIds as string[]))
      .groupBy(['empresa_id', 'dia'])
      .orderBy('dia')
      .execute(),
    db
      .selectFrom('registradora_detalhes')
      .select(['empresa_id', 'dia', 'motivo', sql<number>`sum(urs)::int`.as('urs')])
      .where('dia', '>=', desde)
      .$if(!!empresaIds, (q) => q.where('empresa_id', 'in', empresaIds as string[]))
      .groupBy(['empresa_id', 'dia', 'motivo'])
      .orderBy('dia')
      .execute(),
  ]);
  for (const s of situacoes) {
    const a = r.get(s.empresa_id);
    const motivos = s.motivos as MotivoDaRegistradora[];
    if (!a)
      r.set(s.empresa_id, {
        registradoras: [s.registradora],
        credencial: s.credencial,
        ultima_ur: s.ultima_ur,
        lido_em: s.lido_em,
        motivos,
        paradasPorDia: [],
        temDetalhe: false,
        lojas: s.lojas as LojasRegistradora[],
        referencias: s.referencias as string[],
        dias: [],
      });
    else {
      a.registradoras.push(s.registradora);
      if (a.credencial === 'ok') a.credencial = s.credencial;
      if (s.ultima_ur && (!a.ultima_ur || s.ultima_ur > a.ultima_ur)) a.ultima_ur = s.ultima_ur;
      if (s.lido_em > a.lido_em) a.lido_em = s.lido_em;
      a.motivos = [...a.motivos, ...motivos];
      a.lojas = [...a.lojas, ...(s.lojas as LojasRegistradora[])];
      a.referencias = [...a.referencias, ...(s.referencias as string[])];
    }
  }
  for (const d of dias)
    r.get(d.empresa_id)?.dias.push({
      dia: d.dia,
      parcelas: d.parcelas,
      parcelasComUr: d.com_ur,
      urs: d.urs,
      aceitas: Number(d.aceitas),
    });
  for (const d of detalhes) {
    const x = r.get(d.empresa_id);
    if (!x) continue;
    x.temDetalhe = true;
    if (d.motivo !== 'aceita') x.paradasPorDia.push({ dia: d.dia, codigo: d.motivo, urs: d.urs });
  }
  return r;
}

/** URs da empresa por bandeira no período, só com os dias que têm detalhe. */
export async function ursPorBandeira(db: Banco, empresaId: string, de: string, ate: string) {
  return db
    .selectFrom('registradora_detalhes')
    .select([
      'bandeira',
      sql<number>`sum(urs)::int`.as('urs'),
      sql<number>`coalesce(sum(urs) filter (where motivo <> 'aceita'), 0)::int`.as('paradas'),
    ])
    .where('empresa_id', '=', empresaId)
    .where('dia', '>=', de)
    .where('dia', '<=', ate)
    .groupBy('bandeira')
    .orderBy(sql`2 desc`)
    .execute();
}

export async function ultimaLeituraRegistradora(db: Banco): Promise<Date | null> {
  const r = await db
    .selectFrom('registradora_situacao')
    .select((eb) => eb.fn.max('lido_em').as('em'))
    .executeTakeFirst();
  return (r?.em as Date | null) ?? null;
}

// ---------------- Casos críticos ----------------

/** Os casos críticos já conhecidos destas empresas, com a situação da demanda que cada um abriu. */
export async function criticosConhecidos(db: Banco, empresaIds: string[]) {
  if (!empresaIds.length) return new Map<string, { status: string | null; fechada_em: Date | null }>();
  const r = await db
    .selectFrom('registradora_criticos as c')
    .leftJoin('demandas as d', 'd.id', 'c.demanda_id')
    .select(['c.empresa_id', 'd.status', 'd.concluida_em', 'd.status_desde'])
    .where('c.empresa_id', 'in', empresaIds)
    .execute();
  return new Map(
    r.map((x) => [x.empresa_id, { status: x.status, fechada_em: x.concluida_em ?? x.status_desde }]),
  );
}

export async function gravarCritico(db: Banco, empresaId: string, demandaId: string | null) {
  await db
    .insertInto('registradora_criticos')
    .values({ empresa_id: empresaId, demanda_id: demandaId })
    .onConflict((oc) => oc.column('empresa_id').doUpdateSet({ demanda_id: demandaId }))
    .execute();
}

export async function tirarCriticos(db: Banco, empresaIds: string[]) {
  if (empresaIds.length)
    await db.deleteFrom('registradora_criticos').where('empresa_id', 'in', empresaIds).execute();
}
