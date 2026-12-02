import { readFileSync } from 'node:fs';
import { carregarEnvLocal, criarBanco, tickets } from '@saude/db';
import { sql } from 'kysely';
import { lerCsv } from '../modulos/cadastro/csv';

/**
 * Deixa no banco só as empresas ativas da planilha que não são de homologação; apaga o resto.
 * Sem --apagar, só mostra o que aconteceria.
 *
 * Fica: linha da planilha com situacao = 1 e sem HML/HOMOLOG no nome (fantasia ou razão social).
 * Sai: qualquer outra empresa do banco (inativas, [HML], e as que não estão na planilha, como as
 * "Cliente 123" criadas pela importação de usuários), com os usuários delas, atritos, notas, ajustes,
 * métricas e histórico de score. Mensagens, atendimentos e tickets ficam no banco sem empresa.
 *
 * No Docker (PowerShell, na pasta do projeto, com o CSV nela):
 *   docker compose run --rm -v ${PWD}:/dados api node dist/scripts/manter-empresas.js /dados/empresas.csv
 *   docker compose run --rm -v ${PWD}:/dados api node dist/scripts/manter-empresas.js /dados/empresas.csv --apagar
 */
const HML = /\bhml\b|\[hml|homolog/i;

export function empresasParaManter(csv: string): { manter: Set<string>; descartadas: number } {
  const { cabecalho, linhas } = lerCsv(csv);
  const col = (nome: string) => cabecalho.findIndex((c) => c.trim().toLowerCase() === nome);
  const [iId, iFantasia, iRazao, iSit] = ['id', 'nome_fantasia', 'razao_social', 'situacao'].map(col);
  if ([iId, iFantasia, iSit].some((i) => i === undefined || i < 0))
    throw new Error('a planilha precisa das colunas id, nome_fantasia e situacao');
  const manter = new Set<string>();
  let descartadas = 0;
  for (const l of linhas) {
    const id = (l[iId as number] ?? '').trim();
    const nome = `${l[iFantasia as number] ?? ''} ${iRazao !== undefined && iRazao >= 0 ? (l[iRazao] ?? '') : ''}`;
    if (id && (l[iSit as number] ?? '').trim() === '1' && !HML.test(nome)) manter.add(id);
    else descartadas++;
  }
  return { manter, descartadas };
}

async function main() {
  carregarEnvLocal();
  const arquivo = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const apagar = process.argv.includes('--apagar');
  if (!arquivo) {
    console.error('uso: manter-empresas.js <empresas.csv> [--apagar]');
    process.exit(2);
  }
  const { manter } = empresasParaManter(readFileSync(arquivo, 'utf8'));
  if (manter.size === 0)
    throw new Error('nenhuma empresa para manter: confira a planilha antes de apagar tudo');

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL não definida');
  const db = criarBanco({ url, maxConexoes: 2, aplicacao: 'manter-empresas' });
  try {
    const todas = await db.selectFrom('empresas').select(['id', 'customer_id', 'nome']).execute();
    const sair = todas.filter((e) => !e.customer_id || !manter.has(e.customer_id));
    const ids = sair.map((e) => e.id);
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
      `empresas no banco: ${todas.length} · ficam: ${ficam} · saem: ${sair.length} (com ${usuarios?.n ?? 0} usuários)`,
    );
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
