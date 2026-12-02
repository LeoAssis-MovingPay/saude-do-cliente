import { sql } from 'kysely';
import type { Banco } from '../conexao';

export interface NivelBanco {
  letra: string;
  nome: string;
  minimoCentavos: number;
  peso: number;
}
export interface ConfigBanco {
  janela: 'mes_fechado' | 'media_3m';
  alertaQuedaPct: number;
  limites: { p1: number; p2: number; p3: number; p4: number };
  atualizadoPor: string | null;
  atualizadoEm: Date;
}
export interface ExcecaoBanco {
  empresa_id: string;
  empresa_nome: string;
  letra: string;
  motivo: string;
  valido_ate: string | null;
  criado_por: string;
  criado_em: Date;
  vencida: boolean;
}

/** Níveis (do maior mínimo para o menor), config e exceções (inclusive vencidas, marcadas). */
export async function carregarRegras(db: Banco, hoje: string) {
  const [niveis, config, excecoes] = await Promise.all([
    db.selectFrom('tpv_niveis').selectAll().orderBy('minimo_centavos', 'desc').execute(),
    db.selectFrom('tpv_config').selectAll().executeTakeFirst(),
    db
      .selectFrom('tpv_excecoes as x')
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
      .execute(),
  ]);
  return {
    niveis: niveis.map(
      (n): NivelBanco => ({ letra: n.letra, nome: n.nome, minimoCentavos: n.minimo_centavos, peso: n.peso }),
    ),
    config: {
      janela: config?.janela ?? 'mes_fechado',
      alertaQuedaPct: config?.alerta_queda_pct ?? 30,
      limites: config?.limites ?? { p1: 70, p2: 50, p3: 30, p4: 15 },
      atualizadoPor: config?.atualizado_por ?? null,
      atualizadoEm: config?.atualizado_em ?? new Date(0),
    } satisfies ConfigBanco,
    excecoes: excecoes.map(
      (x): ExcecaoBanco => ({ ...x, vencida: x.valido_ate !== null && x.valido_ate < hoje }),
    ),
  };
}

/** TPV por empresa e mês (YYYY-MM → centavos), a partir de `desdeMes` (YYYY-MM). */
export async function tpvPorMes(db: Banco, desdeMes: string, empresaIds?: string[]) {
  if (empresaIds && empresaIds.length === 0) return new Map<string, Map<string, number>>();
  const linhas = await db
    .selectFrom('tpv_mensal')
    .select(['empresa_id', sql<string>`to_char(mes, 'YYYY-MM')`.as('mes'), 'valor_centavos'])
    .where('mes', '>=', `${desdeMes}-01`)
    .$if(!!empresaIds, (q) => q.where('empresa_id', 'in', empresaIds as string[]))
    .execute();
  const r = new Map<string, Map<string, number>>();
  for (const l of linhas) {
    const m = r.get(l.empresa_id) ?? new Map<string, number>();
    m.set(l.mes, Number(l.valor_centavos));
    r.set(l.empresa_id, m);
  }
  return r;
}

/** customer_id → id do painel (empresas ativas e inativas). */
export async function empresasPorCustomer(db: Banco, customers: string[]) {
  if (customers.length === 0) return new Map<string, string>();
  const r = await db
    .selectFrom('empresas')
    .select(['id', 'customer_id'])
    .where('customer_id', 'in', customers)
    .execute();
  return new Map(r.map((e) => [e.customer_id as string, e.id]));
}

/** Grava (substitui) o TPV de cada empresa e mês. */
export async function gravarTpv(
  db: Banco,
  linhas: { empresa_id: string; mes: string; centavos: number; transacoes: number | null }[],
  fonte: string,
) {
  if (linhas.length === 0) return 0;
  for (let i = 0; i < linhas.length; i += 1000) {
    await db
      .insertInto('tpv_mensal')
      .values(
        linhas.slice(i, i + 1000).map((l) => ({
          empresa_id: l.empresa_id,
          mes: `${l.mes}-01`,
          valor_centavos: l.centavos,
          transacoes: l.transacoes,
          fonte,
        })),
      )
      .onConflict((oc) =>
        oc.columns(['empresa_id', 'mes']).doUpdateSet((eb) => ({
          valor_centavos: eb.ref('excluded.valor_centavos'),
          transacoes: eb.ref('excluded.transacoes'),
          fonte: eb.ref('excluded.fonte'),
          atualizado_em: new Date(),
        })),
      )
      .execute();
  }
  return linhas.length;
}

/** Último envio de TPV (para o rodapé e a tela de níveis). */
export async function ultimoEnvio(db: Banco) {
  const r = await db
    .selectFrom('tpv_mensal')
    .select([
      sql<Date | null>`max(atualizado_em)`.as('em'),
      sql<string | null>`to_char(max(mes), 'YYYY-MM')`.as('mes'),
    ])
    .executeTakeFirst();
  return { em: r?.em ?? null, mes: r?.mes ?? null };
}

export async function salvarNiveis(
  db: Banco,
  niveis: { letra: string; nome: string; minimo_centavos: number; peso: number }[],
) {
  await db.transaction().execute(async (trx) => {
    const letras = niveis.map((n) => n.letra);
    // exceção num nível que sumiu cai para o nível mais próximo? Não: bloqueia, para ninguém perder a exceção sem ver.
    const orfas = await trx
      .selectFrom('tpv_excecoes')
      .select('letra')
      .where('letra', 'not in', letras)
      .execute();
    if (orfas.length)
      throw new Error(`nivel_com_excecao:${[...new Set(orfas.map((o) => o.letra))].join(',')}`);
    await trx.deleteFrom('tpv_niveis').where('letra', 'not in', letras).execute();
    await trx
      .insertInto('tpv_niveis')
      .values(niveis)
      .onConflict((oc) =>
        oc.column('letra').doUpdateSet((eb) => ({
          nome: eb.ref('excluded.nome'),
          minimo_centavos: eb.ref('excluded.minimo_centavos'),
          peso: eb.ref('excluded.peso'),
        })),
      )
      .execute();
  });
}

export async function salvarConfig(
  db: Banco,
  c: { janela: 'mes_fechado' | 'media_3m'; alerta_queda_pct: number; limites: ConfigBanco['limites'] },
  por: string,
) {
  await db
    .updateTable('tpv_config')
    .set({ ...c, limites: JSON.stringify(c.limites), atualizado_por: por, atualizado_em: new Date() })
    .where('id', '=', true)
    .execute();
}

export async function salvarExcecao(
  db: Banco,
  x: { empresa_id: string; letra: string; motivo: string; valido_ate: string | null; criado_por: string },
) {
  await db
    .insertInto('tpv_excecoes')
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
  const r = await db.deleteFrom('tpv_excecoes').where('empresa_id', '=', empresaId).executeTakeFirst();
  return Number(r.numDeletedRows) > 0;
}
