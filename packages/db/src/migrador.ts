import { type Kysely, type Migration, type MigrationProvider, Migrator } from 'kysely';
import * as m0001 from './migracoes/0001_inicial';

/**
 * Lista explícita de migrações (funciona igual em ts e no build). Nova migração:
 * crie `migracoes/000N_descricao.ts` com `up`/`down` e registre aqui.
 */
const MIGRACOES: Record<string, Migration> = {
  '0001_inicial': m0001,
};

class ProvedorEmCodigo implements MigrationProvider {
  async getMigrations() {
    return MIGRACOES;
  }
}

// biome-ignore lint/suspicious/noExplicitAny: o migrador opera sobre qualquer esquema
export async function migrarParaUltima(db: Kysely<any>) {
  const migrator = new Migrator({ db, provider: new ProvedorEmCodigo() });
  const { error, results } = await migrator.migrateToLatest();
  return { error, results: results ?? [] };
}
