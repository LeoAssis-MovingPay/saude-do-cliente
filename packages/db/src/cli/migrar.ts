import { criarBanco } from '../conexao';
import { carregarEnvLocal } from '../env-local';
import { migrarParaUltima } from '../migrador';

async function main() {
  carregarEnvLocal();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL não definida');
  const db = criarBanco({ url, maxConexoes: 1, aplicacao: 'migracoes' });
  const { error, results } = await migrarParaUltima(db);
  for (const r of results) console.log(`${r.status === 'Success' ? 'ok ' : 'ERRO'} ${r.migrationName}`);
  if (results.length === 0 && !error) console.log('nada a migrar');
  await db.destroy();
  if (error) {
    console.error(error);
    process.exit(1);
  }
}

void main();
