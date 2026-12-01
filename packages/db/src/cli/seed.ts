import { MOTIVOS_PADRAO } from '@saude/contracts';
import { criarBanco } from '../conexao';
import { carregarEnvLocal } from '../env-local';

/**
 * Carga inicial: motivos oficiais. Com `--demo`, cria empresas e usuários fictícios para testar localmente.
 * Uso: pnpm db:seed            (só motivos)
 *      pnpm db:seed -- --demo  (motivos + dados de exemplo)
 */
async function main() {
  carregarEnvLocal();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL não definida');
  const db = criarBanco({ url, maxConexoes: 1, aplicacao: 'seed' });

  await db
    .insertInto('motivos')
    .values(MOTIVOS_PADRAO.map((m) => ({ codigo: m.codigo, descricao: m.descricao })))
    .onConflict((oc) =>
      oc.column('codigo').doUpdateSet((eb) => ({ descricao: eb.ref('excluded.descricao') })),
    )
    .execute();
  console.log(`motivos: ${MOTIVOS_PADRAO.length}`);

  if (process.argv.includes('--demo') || process.env.SEED_DEMO === '1') {
    const empresas = [
      { id: 'emp_alfapay', nome: 'Alfa Pay', responsavel: 'Ana', jira_organizacao: 'Alfa Pay' },
      { id: 'emp_deltacard', nome: 'Delta Card', responsavel: 'Bruno', jira_organizacao: 'Delta Card' },
      { id: 'emp_cobalto', nome: 'Cobalto Sub', responsavel: 'Bruno', jira_organizacao: 'Cobalto Sub' },
    ];
    await db
      .insertInto('empresas')
      .values(empresas)
      .onConflict((oc) => oc.column('id').doNothing())
      .execute();
    await db
      .insertInto('usuarios')
      .values([
        {
          id: 'usr_marcos',
          empresa_id: 'emp_alfapay',
          nome: 'Marcos Lima',
          area: 'Financeiro',
          telefone: '+5511999990001',
          email: 'marcos@alfapay.exemplo',
          jira_account_id: 'jira-marcos',
          chatwoot_contact_id: 4821,
        },
        {
          id: 'usr_paula',
          empresa_id: 'emp_alfapay',
          nome: 'Paula Souza',
          area: 'Financeiro',
          telefone: '+5511999990002',
          email: 'paula@alfapay.exemplo',
        },
        {
          id: 'usr_rafael',
          empresa_id: 'emp_alfapay',
          nome: 'Rafael Costa',
          area: 'TI',
          telefone: '+5511999990003',
        },
        {
          id: 'usr_carla',
          empresa_id: 'emp_deltacard',
          nome: 'Carla Mendes',
          area: 'Operações',
          telefone: '+5511977776666',
        },
        {
          id: 'usr_joao',
          empresa_id: 'emp_cobalto',
          nome: 'João Pires',
          area: 'Financeiro',
          telefone: '+5511955554444',
        },
      ])
      .onConflict((oc) => oc.column('id').doNothing())
      .execute();
    await db
      .insertInto('grupos')
      .values([{ jid: '120363000000000001@g.us', empresa_id: 'emp_alfapay', nome: 'Alfa Pay | Suporte' }])
      .onConflict((oc) => oc.column('jid').doNothing())
      .execute();
    console.log('demo: 3 empresas, 5 usuários, 1 grupo');
  }
  await db.destroy();
}

void main();
