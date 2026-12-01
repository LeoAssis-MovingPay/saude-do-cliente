import { type Kysely, type Migration, type MigrationProvider, Migrator } from 'kysely';
import * as m0001 from './migracoes/0001_inicial';
import * as m0002 from './migracoes/0002_cadastro';
import * as m0003 from './migracoes/0003_nono_digito';

/**
 * Lista explícita de migrações (funciona igual em ts e no build). Nova migração:
 * crie `migracoes/000N_descricao.ts` com `up`/`down` e registre aqui.
 */
const MIGRACOES: Record<string, Migration> = {
  '0001_inicial': m0001,
  '0002_cadastro': m0002,
  '0003_nono_digito': m0003,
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
