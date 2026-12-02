import { readFileSync } from 'node:fs';
import { carregarEnvLocal, criarBanco, tickets } from '@saude/db';
import { sql } from 'kysely';
import { lerCsv } from '../modulos/cadastro/csv';

/**
 * Deixa no banco só as empresas ativas da planilha que não são de homologação; apaga o resto.
 * Sem --apagar, só mostra o que aconteceria.
 *
 * Fica: linha da planilha com situacao = 1 e sem HML/HOMOLOG no nome (fantasia ou razão social).
 * Empresa de homologação com par real (mesmo nome sem o [HML], e a real fica): usuários, mensagens,
 * atendimentos, tickets, grupos, atritos, notas e ajustes passam para a real antes de apagar a [HML].
 * Par que o nome não acha: --par <customer HML>=<customer real> (pode repetir).
 * Sai: qualquer outra empresa do banco (inativas, [HML] sem par, e as que não estão na planilha, como as
 * "Cliente 123" criadas pela importação de usuários), com os usuários delas, atritos, notas, ajustes,
 * métricas e histórico de score. Mensagens, atendimentos e tickets ficam no banco sem empresa.
 * Depois de apagar, rode o reprocessar-metricas para a empresa real somar o que veio da [HML].
 *
 * No Docker (PowerShell, na pasta do projeto, com o CSV nela):
 *   docker compose run --rm -v ${PWD}:/dados api node dist/scripts/manter-empresas.js /dados/empresas.csv
 *   docker compose run --rm -v ${PWD}:/dados api node dist/scripts/manter-empresas.js /dados/empresas.csv --apagar
 */
const HML = /\bhml\b|\[hml|homolog/i;

const TABELAS_DA_EMPRESA = [
  'usuarios',
  'mensagens',
  'atendimentos',
  'tickets',
  'grupos',
  'sugestoes',
  'atritos',
  'notas',
  'ajustes_manuais',
  'acoes',
] as const;

/** Nome sem a marca de homologação, sem acento, pontuação e sufixo societário, para comparar. */
export function nomeBase(nome: string): string {
  return nome
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/\[\s*(HML|HOMOLOG\w*)\s*\]?|\bHML\b|\bHOMOLOG\w*/g, ' ')
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\b(LTDA|S A|SA|EIRELI|ME)\b/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

interface Linha {
  id: string;
  fantasia: string;
  razao: string;
  ativa: boolean;
  hml: boolean;
}

function lerLinhas(csv: string): Linha[] {
  const { cabecalho, linhas } = lerCsv(csv);
  const col = (nome: string) => cabecalho.findIndex((c) => c.trim().toLowerCase() === nome);
  const [iId, iFantasia, iRazao, iSit] = ['id', 'nome_fantasia', 'razao_social', 'situacao'].map(col);
  if ([iId, iFantasia, iSit].some((i) => i === undefined || i < 0))
    throw new Error('a planilha precisa das colunas id, nome_fantasia e situacao');
  return linhas
    .map((l) => {
      const fantasia = (l[iFantasia as number] ?? '').trim();
      const razao = iRazao !== undefined && iRazao >= 0 ? (l[iRazao] ?? '').trim() : '';
      return {
        id: (l[iId as number] ?? '').trim(),
        fantasia,
        razao,
        ativa: (l[iSit as number] ?? '').trim() === '1',
        hml: HML.test(`${fantasia} ${razao}`),
      };
    })
    .filter((l) => l.id);
}

/**
 * Para cada empresa [HML] da planilha, a empresa real que fica: mesmo nome fantasia sem a marca;
 * se não houver, mesma razão social. Só vale se houver exatamente uma real ativa com esse nome.
 */
export function paresHml(csv: string): { pares: Map<string, string>; semPar: string[] } {
  const todas = lerLinhas(csv);
  const reais = todas.filter((l) => l.ativa && !l.hml);
  const pares = new Map<string, string>();
  const semPar: string[] = [];
  for (const h of todas.filter((l) => l.hml)) {
    const f = nomeBase(h.fantasia);
    const r = nomeBase(h.razao);
    let c = reais.filter((l) => f && nomeBase(l.fantasia) === f);
    if (c.length === 0) c = reais.filter((l) => r && nomeBase(l.razao) === r);
    if (c.length === 1 && c[0]) pares.set(h.id, c[0].id);
    else semPar.push(h.id);
  }
  return { pares, semPar };
}

export function empresasParaManter(csv: string): { manter: Set<string>; descartadas: number } {
  const manter = new Set<string>();
  let descartadas = 0;
  for (const l of lerLinhas(csv)) {
    if (l.ativa && !l.hml) manter.add(l.id);
    else descartadas++;
  }
  return { manter, descartadas };
}

/** --par 60=2 --par 39=82 (customer da [HML] = customer da real) */
function paresManuais(argv: string[]): Map<string, string> {
  const m = new Map<string, string>();
  argv.forEach((a, i) => {
    const v = a.startsWith('--par=') ? a.slice(6) : a === '--par' ? argv[i + 1] : undefined;
    if (!v) return;
    const [h, r] = v.split('=').map((x) => x.trim());
    if (!h || !r) throw new Error(`--par inválido: ${v} (use --par <customer HML>=<customer real>)`);
    m.set(h, r);
  });
  return m;
}

async function main() {
  carregarEnvLocal();
  const args = process.argv.slice(2);
  const arquivo = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--par');
  const apagar = process.argv.includes('--apagar');
  if (!arquivo) {
    console.error('uso: manter-empresas.js <empresas.csv> [--apagar]');
    process.exit(2);
  }
  const csv = readFileSync(arquivo, 'utf8');
  const { manter } = empresasParaManter(csv);
  const { pares: paresNome } = paresHml(csv);
  const manuais = paresManuais(args);
  for (const [h, r] of manuais)
    if (!manter.has(r))
      throw new Error(`--par ${h}=${r}: a empresa ${r} não fica (inativa, HML ou fora da planilha)`);
  const paresCustomer = new Map([...paresNome, ...manuais]);
  if (manter.size === 0)
    throw new Error('nenhuma empresa para manter: confira a planilha antes de apagar tudo');

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL não definida');
  const db = criarBanco({ url, maxConexoes: 2, aplicacao: 'manter-empresas' });
  try {
    const todas = await db.selectFrom('empresas').select(['id', 'customer_id', 'nome']).execute();
    const sair = todas.filter((e) => !e.customer_id || !manter.has(e.customer_id));
    const ids = sair.map((e) => e.id);
    const porCustomer = new Map(todas.filter((e) => e.customer_id).map((e) => [e.customer_id as string, e]));
    // [HML] no banco → empresa real no banco
    const mover: { de: (typeof todas)[number]; para: (typeof todas)[number] }[] = [];
    for (const [h, r] of paresCustomer) {
      const de = porCustomer.get(h);
      const para = porCustomer.get(r);
      if (de && para && ids.includes(de.id)) mover.push({ de, para });
    }
    const usuariosPorEmpresa = new Map(
      (
        await db
          .selectFrom('usuarios')
          .select(['empresa_id', sql<number>`count(*)::int`.as('n')])
          .groupBy('empresa_id')
          .execute()
      ).map((u) => [u.empresa_id, u.n]),
    );
    const movidos = mover.reduce((t, m) => t + (usuariosPorEmpresa.get(m.de.id) ?? 0), 0);
    const ficam = todas.length - sair.length;
    const naoAchadas = [...manter].filter((c) => !todas.some((e) => e.customer_id === c));
    const usuarios = ids.length
      ? await db
          .selectFrom('usuarios')
          .select(sql<number>`count(*)::int`.as('n'))
          .where('empresa_id', 'in', ids)
          .executeTakeFirst()
      : { n: 0 };

    console.log(apagar ? 'APAGANDO' : 'SIMULAÇÃO (nada apagado; use --apagar)');
    console.log(
      `empresas no banco: ${todas.length} · ficam: ${ficam} · saem: ${sair.length} · usuários: ${movidos} passam da [HML] para a real, ${(usuarios?.n ?? 0) - movidos} apagados`,
    );
    for (const m of mover.filter((x) => usuariosPorEmpresa.get(x.de.id)))
      console.log(
        `  ${m.de.nome} (${m.de.customer_id}) → ${m.para.nome} (${m.para.customer_id}): ${usuariosPorEmpresa.get(m.de.id)} usuário(s)`,
      );
    const comPar = new Set(mover.map((m) => m.de.id));
    const hmlSemPar = sair.filter(
      (e) => HML.test(e.nome) && !comPar.has(e.id) && usuariosPorEmpresa.get(e.id),
    );
    if (hmlSemPar.length) {
      console.log(
        '[HML] com usuários e sem empresa real que fica (os usuários serão apagados; use --par se houver par):',
      );
      for (const e of hmlSemPar)
        console.log(`  ${e.nome} (${e.customer_id}): ${usuariosPorEmpresa.get(e.id)} usuário(s)`);
    }
    if (naoAchadas.length)
      console.log(
        `${naoAchadas.length} empresa(s) da planilha não estão no banco (customers_id): ${naoAchadas.join(', ')}`,
      );
    console.log(
      'exemplos que saem:',
      sair
        .slice(0, 15)
        .map((e) => e.nome)
        .join(' | '),
    );
    if (!apagar || ids.length === 0) return;

    await db.transaction().execute(async (trx) => {
      // primeiro a [HML] passa tudo para a real; depois ela sai vazia junto com as outras
      for (const { de, para } of mover) {
        for (const t of TABELAS_DA_EMPRESA)
          await sql`UPDATE ${sql.table(t)} SET empresa_id = ${para.id} WHERE empresa_id = ${de.id}`.execute(
            trx,
          );
      }
      const usr = sql`(SELECT id FROM usuarios WHERE empresa_id = ANY(${ids}::text[]))`;
      // o histórico bruto fica, sem empresa e sem usuário
      await sql`UPDATE mensagens SET empresa_id = NULL, usuario_id = NULL
                 WHERE empresa_id = ANY(${ids}::text[]) OR usuario_id IN ${usr}`.execute(trx);
      await sql`UPDATE atendimentos SET empresa_id = NULL, usuario_id = NULL
                 WHERE empresa_id = ANY(${ids}::text[]) OR usuario_id IN ${usr}`.execute(trx);
      await sql`UPDATE tickets SET empresa_id = NULL, usuario_id = NULL, empresa_origem = NULL
                 WHERE empresa_id = ANY(${ids}::text[]) OR usuario_id IN ${usr}`.execute(trx);
      await sql`UPDATE grupos SET empresa_id = NULL WHERE empresa_id = ANY(${ids}::text[])`.execute(trx);
      await sql`UPDATE sugestoes SET empresa_id = NULL WHERE empresa_id = ANY(${ids}::text[])`.execute(trx);
      for (const t of ['atritos', 'ajustes_manuais', 'notas']) {
        await sql`DELETE FROM ${sql.table(t)} WHERE empresa_id = ANY(${ids}::text[])`.execute(trx);
        // registro de empresa que fica, citando usuário que sai: fica, sem o usuário
        await sql`UPDATE ${sql.table(t)} SET usuario_id = NULL WHERE usuario_id IN ${usr}`.execute(trx);
      }
      await sql`DELETE FROM metricas_diarias WHERE empresa_id = ANY(${ids}::text[])`.execute(trx);
      await sql`DELETE FROM saude_atual WHERE entidade_id = ANY(${ids}::text[]) OR entidade_id IN ${usr}`.execute(
        trx,
      );
      await sql`DELETE FROM saude_snapshots WHERE entidade_id = ANY(${ids}::text[]) OR entidade_id IN ${usr}`.execute(
        trx,
      );
      await sql`DELETE FROM usuarios WHERE empresa_id = ANY(${ids}::text[])`.execute(trx);
      await sql`DELETE FROM empresas WHERE id = ANY(${ids}::text[])`.execute(trx);
    });
    // grupos que ficaram sem empresa voltam como pendência na próxima varredura da tela
    await tickets.recalcularTicketEmpresas(db);
    const r = await db.selectFrom('empresas').select(sql<number>`count(*)::int`.as('n')).executeTakeFirst();
    console.log(`pronto: ${r?.n ?? 0} empresas no banco`);
  } finally {
    await db.destroy();
  }
}

if (require.main === module)
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
