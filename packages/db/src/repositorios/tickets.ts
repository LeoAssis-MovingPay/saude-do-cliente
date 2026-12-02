import { sql } from 'kysely';
import type { Banco } from '../conexao';
import type { EntidadeTipo } from '../tipos';

type Exec = Pick<Banco, 'selectFrom' | 'insertInto' | 'deleteFrom' | 'updateTable'>;
const MS_DIA = 86_400_000;
const ABERTOS = ['aberto', 'aguardando_cliente'] as const;

/**
 * Troca os vínculos que saem dos tickets do lote pelos que vieram agora. O grafo é lido sem direção
 * (um link aparece nos dois tickets no Jira), então basta guardar cada link de um dos lados.
 */
export async function gravarVinculos(
  db: Exec,
  itens: { chave: string; vinculos: { chave: string; tipo?: string | null }[] }[],
) {
  if (itens.length === 0) return;
  const chaves = itens.map((i) => i.chave);
  for (let i = 0; i < chaves.length; i += 2000)
    await db
      .deleteFrom('ticket_vinculos')
      .where('de', 'in', chaves.slice(i, i + 2000))
      .execute();
  const linhas = itens.flatMap((i) =>
    i.vinculos
      .filter((v) => v.chave !== i.chave)
      .map((v) => ({ de: i.chave, para: v.chave, tipo: v.tipo ?? null })),
  );
  for (let i = 0; i < linhas.length; i += 2000)
    await db
      .insertInto('ticket_vinculos')
      .values(linhas.slice(i, i + 2000))
      .onConflict((oc) => oc.columns(['de', 'para']).doUpdateSet((eb) => ({ tipo: eb.ref('excluded.tipo') })))
      .execute();
}

/**
 * Quais empresas cada ticket afeta: a do próprio ticket (direto) e, para DSMM, a dos tickets ligados
 * a ele, até 2 saltos (SUP → DSMM → DSMM). Só DSMM herda empresa: um SUP nunca vira de outra empresa.
 * Recalcula a tabela inteira (poucos milhares de tickets; roda a cada lote do Jira).
 */
export async function recalcularTicketEmpresas(db: Banco) {
  await db.transaction().execute(async (trx) => {
    await sql`DELETE FROM ticket_empresas`.execute(trx);
    await sql`
      INSERT INTO ticket_empresas (chave, empresa_id, via)
      WITH RECURSIVE arestas AS (
        SELECT de AS a, para AS b FROM ticket_vinculos
        UNION
        SELECT para, de FROM ticket_vinculos
      ),
      alcance (chave, empresa_id, saltos) AS (
        SELECT t.chave, t.empresa_id, 0
          FROM tickets t
         WHERE t.empresa_id IS NOT NULL
        UNION
        SELECT ar.b, al.empresa_id, al.saltos + 1
          FROM alcance al
          JOIN arestas ar ON ar.a = al.chave
          JOIN tickets d ON d.chave = ar.b AND d.area = 'dev'
         WHERE al.saltos < 2
      )
      SELECT chave, empresa_id, CASE WHEN min(saltos) = 0 THEN 'direto' ELSE 'vinculo' END
        FROM alcance
       GROUP BY chave, empresa_id`.execute(trx);
  });
}

/** Sinais do Jira de uma entidade, no formato que o score-engine espera. */
export interface SinaisJira {
  ticketsAbertos: { chave: string; prioridade: 'critica' | 'alta' | 'media' | 'baixa' }[];
  supParados: { chave: string; dias: number }[];
  reaberturas30d: number;
  primeiraRespostaJira: { mediaSeg: number | null; n: number; mediaGeralSeg: number | null };
  dsmmBugs: {
    chave: string;
    prioridade: 'critica' | 'alta' | 'media' | 'baixa';
    diasAberto: number;
    grupo: string;
  }[];
  entregas: { chave: string; resolvidoEm: Date }[];
}

export function sinaisJiraVazios(): SinaisJira {
  return {
    ticketsAbertos: [],
    supParados: [],
    reaberturas30d: 0,
    primeiraRespostaJira: { mediaSeg: null, n: 0, mediaGeralSeg: null },
    dsmmBugs: [],
    entregas: [],
  };
}

interface LinhaTicket {
  id: string;
  chave: string;
  area: 'suporte' | 'dev';
  natureza: 'suporte' | 'bug' | 'pedido' | 'outro';
  prioridade: 'critica' | 'alta' | 'media' | 'baixa';
  status: 'aberto' | 'aguardando_cliente' | 'resolvido' | 'cancelado';
  criado_em: Date;
  primeira_resposta_em: Date | null;
  resolvido_em: Date | null;
  reaberturas: number;
  atualizado_em: Date;
}

/** União simples para agrupar tickets ligados. */
class Grupos {
  private pai = new Map<string, string>();
  raiz(x: string): string {
    let r = x;
    while (this.pai.has(r) && this.pai.get(r) !== r) r = this.pai.get(r) as string;
    this.pai.set(x, r);
    return r;
  }
  unir(a: string, b: string) {
    const ra = this.raiz(a);
    const rb = this.raiz(b);
    if (ra !== rb) this.pai.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  }
}

/**
 * Carrega SUP e DSMM que afetam cada entidade e monta os sinais:
 * - SUP abertos (Altíssima/Alta), parados e reabertos: só suporte, fora pedidos, fora quem espera DSMM aberto;
 * - 1ª resposta dos SUP nos últimos 30 dias (e a da carteira);
 * - bugs DSMM abertos, agrupados pelos vínculos DSMM↔DSMM;
 * - pedidos entregues (Melhoria, Feature, Nova função), um por grupo de tickets ligados.
 */
export async function carregarSinaisJira(
  db: Banco,
  tipo: EntidadeTipo,
  ids: string[],
  referencia: Date,
): Promise<Map<string, SinaisJira>> {
  const resultado = new Map(ids.map((id) => [id, sinaisJiraVazios()]));
  if (ids.length === 0) return resultado;
  const ha30 = new Date(referencia.getTime() - 30 * MS_DIA);
  const ha120 = new Date(referencia.getTime() - 120 * MS_DIA);

  // tickets de cada entidade: empresa pela ticket_empresas; usuário pelos tickets dele + DSMMs ligados (2 saltos)
  const linhas =
    tipo === 'empresa'
      ? await sql<LinhaTicket>`
          SELECT te.empresa_id AS id, t.chave, t.area, t.natureza, t.prioridade, t.status, t.criado_em,
                 t.primeira_resposta_em, t.resolvido_em, t.reaberturas, t.atualizado_em
            FROM ticket_empresas te
            JOIN tickets t ON t.chave = te.chave
           WHERE te.empresa_id = ANY(${ids}::text[])
             AND (t.usuario_id IS NULL OR t.usuario_id NOT IN (SELECT id FROM usuarios WHERE interno))
             AND (t.status IN ('aberto', 'aguardando_cliente') OR t.atualizado_em >= ${ha120}
                  OR t.resolvido_em >= ${ha120} OR t.criado_em >= ${ha30})`.execute(db)
      : await sql<LinhaTicket>`
          WITH RECURSIVE arestas AS (
            SELECT de AS a, para AS b FROM ticket_vinculos UNION SELECT para, de FROM ticket_vinculos
          ),
          alcance (id, chave, saltos) AS (
            SELECT usuario_id, chave, 0 FROM tickets WHERE usuario_id = ANY(${ids}::text[])
            UNION
            SELECT al.id, ar.b, al.saltos + 1
              FROM alcance al JOIN arestas ar ON ar.a = al.chave
              JOIN tickets d ON d.chave = ar.b AND d.area = 'dev'
             WHERE al.saltos < 2
          )
          SELECT DISTINCT al.id, t.chave, t.area, t.natureza, t.prioridade, t.status, t.criado_em,
                 t.primeira_resposta_em, t.resolvido_em, t.reaberturas, t.atualizado_em
            FROM alcance al JOIN tickets t ON t.chave = al.chave
           WHERE t.status IN ('aberto', 'aguardando_cliente') OR t.atualizado_em >= ${ha120}
              OR t.resolvido_em >= ${ha120} OR t.criado_em >= ${ha30}`.execute(db);

  const todas = linhas.rows;
  if (todas.length === 0) return resultado;
  const chaves = [...new Set(todas.map((t) => t.chave))];

  const [vinculos, geral] = await Promise.all([
    sql<{
      de: string;
      para: string;
      area_de: string | null;
      area_para: string | null;
      status_de: string | null;
      status_para: string | null;
    }>`
      SELECT v.de, v.para, a.area AS area_de, b.area AS area_para, a.status AS status_de, b.status AS status_para
        FROM ticket_vinculos v
        LEFT JOIN tickets a ON a.chave = v.de
        LEFT JOIN tickets b ON b.chave = v.para
       WHERE v.de = ANY(${chaves}::text[]) OR v.para = ANY(${chaves}::text[])`.execute(db),
    sql<{ media: number | null }>`
      SELECT avg(extract(epoch FROM primeira_resposta_em - criado_em))::float AS media
        FROM tickets
       WHERE area = 'suporte' AND primeira_resposta_em IS NOT NULL AND criado_em >= ${ha30}`.execute(db),
  ]);
  const mediaGeralSeg = geral.rows[0]?.media ?? null;

  // SUP que espera um ticket de desenvolvimento aberto: quem pesa é o DSMM
  const esperaDev = new Set<string>();
  const vizinhos = new Map<string, string[]>();
  for (const v of vinculos.rows) {
    if (v.area_para === 'dev' && ABERTOS.includes(v.status_para as 'aberto')) esperaDev.add(v.de);
    if (v.area_de === 'dev' && ABERTOS.includes(v.status_de as 'aberto')) esperaDev.add(v.para);
    vizinhos.set(v.de, [...(vizinhos.get(v.de) ?? []), v.para]);
    vizinhos.set(v.para, [...(vizinhos.get(v.para) ?? []), v.de]);
  }

  const porEntidade = new Map<string, LinhaTicket[]>();
  for (const t of todas) porEntidade.set(t.id, [...(porEntidade.get(t.id) ?? []), t]);

  for (const [id, lista] of porEntidade) {
    const s = resultado.get(id);
    if (!s) continue;
    const dias = (d: Date) => Math.floor((referencia.getTime() - new Date(d).getTime()) / MS_DIA);
    const doSuporte = lista.filter((t) => t.area === 'suporte' && t.natureza !== 'pedido');

    for (const t of doSuporte) {
      if (t.status === 'aberto' && !esperaDev.has(t.chave)) {
        s.ticketsAbertos.push({ chave: t.chave, prioridade: t.prioridade });
        s.supParados.push({ chave: t.chave, dias: dias(t.criado_em) });
      }
      if (new Date(t.atualizado_em) >= ha30) s.reaberturas30d += t.reaberturas;
    }

    const respostas = doSuporte.filter((t) => t.primeira_resposta_em && new Date(t.criado_em) >= ha30);
    if (respostas.length) {
      const soma = respostas.reduce(
        (a, t) =>
          a + (new Date(t.primeira_resposta_em as Date).getTime() - new Date(t.criado_em).getTime()) / 1000,
        0,
      );
      s.primeiraRespostaJira = { mediaSeg: soma / respostas.length, n: respostas.length, mediaGeralSeg };
    } else s.primeiraRespostaJira = { mediaSeg: null, n: 0, mediaGeralSeg };

    // bugs DSMM: DSMMs ligados entre si são a mesma falha
    const bugs = lista.filter(
      (t) => t.area === 'dev' && t.natureza === 'bug' && ABERTOS.includes(t.status as 'aberto'),
    );
    const gBugs = new Grupos();
    const devDaEntidade = new Set(lista.filter((t) => t.area === 'dev').map((t) => t.chave));
    for (const b of bugs)
      for (const n of vizinhos.get(b.chave) ?? []) if (devDaEntidade.has(n)) gBugs.unir(b.chave, n);
    s.dsmmBugs = bugs.map((b) => ({
      chave: b.chave,
      prioridade: b.prioridade,
      diasAberto: dias(b.criado_em),
      grupo: gBugs.raiz(b.chave),
    }));

    // pedidos: um por grupo (SUP "Nova função" ligado a Feature/Melhoria conta uma vez)
    const pedidos = lista.filter((t) => t.natureza === 'pedido');
    const chavesPedido = new Set(pedidos.map((p) => p.chave));
    const gPed = new Grupos();
    for (const p of pedidos)
      for (const n of vizinhos.get(p.chave) ?? []) if (chavesPedido.has(n)) gPed.unir(p.chave, n);
    const grupos = new Map<string, LinhaTicket[]>();
    for (const p of pedidos) grupos.set(gPed.raiz(p.chave), [...(grupos.get(gPed.raiz(p.chave)) ?? []), p]);
    for (const membros of grupos.values()) {
      const dev = membros.filter((m) => m.area === 'dev');
      const decide = dev.length ? dev : membros; // entrega de verdade é a do desenvolvimento
      if (!decide.every((m) => m.status === 'resolvido' && m.resolvido_em)) continue;
      const ultimo = decide.reduce((a, b) =>
        new Date(a.resolvido_em as Date) >= new Date(b.resolvido_em as Date) ? a : b,
      );
      s.entregas.push({ chave: ultimo.chave, resolvidoEm: new Date(ultimo.resolvido_em as Date) });
    }
  }
  return resultado;
}

// ---------- Tela de tickets ----------

export interface FiltroTickets {
  busca?: string | undefined;
  area?: 'suporte' | 'dev' | undefined;
  natureza?: 'suporte' | 'bug' | 'pedido' | 'outro' | undefined;
  situacao: 'abertos' | 'resolvidos' | 'todos';
  empresa_id?: string | undefined;
  prioridade?: 'critica' | 'alta' | 'media' | 'baixa' | undefined;
  /** só tickets com vínculo */
  vinculados?: boolean | undefined;
  ordem: 'recentes' | 'antigos' | 'impacto' | 'prioridade';
  pagina: number;
  limite: number;
}

export interface TicketLista {
  chave: string;
  resumo: string | null;
  area: 'suporte' | 'dev';
  natureza: 'suporte' | 'bug' | 'pedido' | 'outro';
  tipo: string | null;
  prioridade: 'critica' | 'alta' | 'media' | 'baixa';
  status: string;
  status_jira: string | null;
  resolucao: string | null;
  criado_em: string;
  primeira_resposta_em: string | null;
  resolvido_em: string | null;
  reaberturas: number;
  empresas: { id: string; nome: string; via: string }[];
  vinculos: {
    chave: string;
    area: string;
    natureza: string;
    status: string;
    prioridade: string;
    resumo: string | null;
  }[];
}

const COLUNAS_LISTA = sql`
  t.chave, t.resumo, t.area, t.natureza, t.tipo, t.prioridade, t.status, t.status_jira, t.resolucao,
  t.criado_em, t.primeira_resposta_em, t.resolvido_em, t.reaberturas,
  coalesce((SELECT json_agg(json_build_object('id', e.id, 'nome', e.nome, 'via', te.via) ORDER BY te.via, e.nome)
              FROM ticket_empresas te JOIN empresas e ON e.id = te.empresa_id
             WHERE te.chave = t.chave), '[]') AS empresas,
  coalesce((SELECT json_agg(json_build_object('chave', o.chave, 'area', o.area, 'natureza', o.natureza,
                                              'status', o.status, 'prioridade', o.prioridade, 'resumo', o.resumo)
                            ORDER BY o.area DESC, o.chave)
              FROM (SELECT DISTINCT CASE WHEN v.de = t.chave THEN v.para ELSE v.de END AS outro
                      FROM ticket_vinculos v WHERE v.de = t.chave OR v.para = t.chave) x
              JOIN tickets o ON o.chave = x.outro), '[]') AS vinculos`;

export async function listarTickets(db: Banco, f: FiltroTickets) {
  const where = [sql`true`];
  if (f.busca) {
    const b = `%${f.busca.trim()}%`;
    where.push(sql`(t.chave ILIKE ${b} OR t.resumo ILIKE ${b})`);
  }
  if (f.area) where.push(sql`t.area = ${f.area}`);
  if (f.natureza) where.push(sql`t.natureza = ${f.natureza}`);
  if (f.prioridade) where.push(sql`t.prioridade = ${f.prioridade}`);
  if (f.situacao === 'abertos') where.push(sql`t.status IN ('aberto', 'aguardando_cliente')`);
  if (f.situacao === 'resolvidos') where.push(sql`t.status IN ('resolvido', 'cancelado')`);
  if (f.empresa_id)
    where.push(
      sql`EXISTS (SELECT 1 FROM ticket_empresas te WHERE te.chave = t.chave AND te.empresa_id = ${f.empresa_id})`,
    );
  if (f.vinculados)
    where.push(sql`EXISTS (SELECT 1 FROM ticket_vinculos v WHERE v.de = t.chave OR v.para = t.chave)`);
  const filtro = sql.join(where, sql` AND `);
  const ordem = {
    recentes: sql`t.criado_em DESC`,
    antigos: sql`t.criado_em ASC`,
    impacto: sql`(SELECT count(*) FROM ticket_empresas te WHERE te.chave = t.chave) DESC, t.criado_em ASC`,
    prioridade: sql`array_position(ARRAY['critica','alta','media','baixa']::text[], t.prioridade), t.criado_em ASC`,
  }[f.ordem];

  const [itens, total, contagem] = await Promise.all([
    sql<TicketLista>`SELECT ${COLUNAS_LISTA} FROM tickets t WHERE ${filtro} ORDER BY ${ordem}
                     LIMIT ${f.limite} OFFSET ${(f.pagina - 1) * f.limite}`.execute(db),
    sql<{ n: number }>`SELECT count(*)::int AS n FROM tickets t WHERE ${filtro}`.execute(db),
    sql<{ area: string; natureza: string; abertos: number; total: number }>`
      SELECT area, natureza, count(*) FILTER (WHERE status IN ('aberto', 'aguardando_cliente'))::int AS abertos,
             count(*)::int AS total
        FROM tickets t
       WHERE ${f.empresa_id ? sql`EXISTS (SELECT 1 FROM ticket_empresas te WHERE te.chave = t.chave AND te.empresa_id = ${f.empresa_id})` : sql`true`}
       GROUP BY area, natureza`.execute(db),
  ]);
  return {
    itens: itens.rows,
    total: total.rows[0]?.n ?? 0,
    pagina: f.pagina,
    limite: f.limite,
    resumo: contagem.rows,
  };
}

/** Um ticket com o grafo de vínculos ao redor (até 2 saltos) e as empresas afetadas. */
export async function detalheTicket(db: Banco, chave: string) {
  const t = await sql<TicketLista>`SELECT ${COLUNAS_LISTA} FROM tickets t WHERE t.chave = ${chave}`.execute(
    db,
  );
  const ticket = t.rows[0];
  if (!ticket) return null;
  const grafo = await sql<{ de: string; para: string; tipo: string | null }>`
    WITH RECURSIVE arestas AS (
      SELECT de AS a, para AS b, tipo FROM ticket_vinculos UNION SELECT para, de, tipo FROM ticket_vinculos
    ),
    alcance (chave, saltos) AS (
      SELECT ${chave}::text, 0
      UNION
      SELECT ar.b, al.saltos + 1 FROM alcance al JOIN arestas ar ON ar.a = al.chave WHERE al.saltos < 2
    )
    SELECT DISTINCT v.de, v.para, v.tipo
      FROM ticket_vinculos v
     WHERE v.de IN (SELECT chave FROM alcance) AND v.para IN (SELECT chave FROM alcance)`.execute(db);
  const chaves = [...new Set([chave, ...grafo.rows.flatMap((g) => [g.de, g.para])])];
  const nos = await sql<{
    chave: string;
    resumo: string | null;
    area: string;
    natureza: string;
    status: string;
    prioridade: string;
    criado_em: string;
    resolvido_em: string | null;
    empresas: { id: string; nome: string }[];
  }>`
    SELECT t.chave, t.resumo, t.area, t.natureza, t.status, t.prioridade, t.criado_em, t.resolvido_em,
           coalesce((SELECT json_agg(json_build_object('id', e.id, 'nome', e.nome))
                       FROM ticket_empresas te JOIN empresas e ON e.id = te.empresa_id WHERE te.chave = t.chave), '[]') AS empresas
      FROM tickets t WHERE t.chave = ANY(${chaves}::text[])`.execute(db);
  const conhecidos = new Set(nos.rows.map((n) => n.chave));
  return {
    ticket,
    nos: [
      ...nos.rows,
      // ticket citado num vínculo mas que o Grok ainda não mandou
      ...chaves.filter((c) => !conhecidos.has(c)).map((c) => ({ chave: c, desconhecido: true })),
    ],
    arestas: grafo.rows,
  };
}
