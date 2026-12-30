import { type Kysely, type Migration, type MigrationProvider, Migrator } from 'kysely';
import * as m0001 from './migracoes/0001_inicial';
import * as m0002 from './migracoes/0002_cadastro';
import * as m0003 from './migracoes/0003_nono_digito';
import * as m0004 from './migracoes/0004_entrada_pendencias';
import * as m0005 from './migracoes/0005_sem_dados';
import * as m0006 from './migracoes/0006_jira';
import * as m0007 from './migracoes/0007_sync';
import * as m0008 from './migracoes/0008_lancamentos';
import * as m0009 from './migracoes/0009_tpv';
import * as m0010 from './migracoes/0010_contas';
import * as m0011 from './migracoes/0011_empresas_ocultas';
import * as m0012 from './migracoes/0012_tokens_conta';
import * as m0013 from './migracoes/0013_logs';
import * as m0014 from './migracoes/0014_interna_sugestoes';
import * as m0015 from './migracoes/0015_suporte';
import * as m0016 from './migracoes/0016_suporte_contexto';
import * as m0017 from './migracoes/0017_suporte_rotinas';
import * as m0018 from './migracoes/0018_suporte_regras';
import * as m0019 from './migracoes/0019_contexto_pedido';
import * as m0020 from './migracoes/0020_uso_registradora';
import * as m0021 from './migracoes/0021_conexoes';
import * as m0022 from './migracoes/0022_rotinas';
import * as m0023 from './migracoes/0023_encerramento';
import * as m0024 from './migracoes/0024_urs_e_massa';
import * as m0025 from './migracoes/0025_prioridade_pelo_uso';
import * as m0026 from './migracoes/0026_peso_uso_e_criticos';
import * as m0027 from './migracoes/0027_massa_vinculada';

/**
 * Lista explícita de migrações (funciona igual em ts e no build). Nova migração:
 * crie `migracoes/000N_descricao.ts` com `up`/`down` e registre aqui.
 */
const MIGRACOES: Record<string, Migration> = {
  '0001_inicial': m0001,
  '0002_cadastro': m0002,
  '0003_nono_digito': m0003,
  '0004_entrada_pendencias': m0004,
  '0005_sem_dados': m0005,
  '0006_jira': m0006,
  '0007_sync': m0007,
  '0008_lancamentos': m0008,
  '0009_tpv': m0009,
  '0010_contas': m0010,
  '0011_empresas_ocultas': m0011,
  '0012_tokens_conta': m0012,
  '0013_logs': m0013,
  '0014_interna_sugestoes': m0014,
  '0015_suporte': m0015,
  '0016_suporte_contexto': m0016,
  '0017_suporte_rotinas': m0017,
  '0018_suporte_regras': m0018,
  '0019_contexto_pedido': m0019,
  '0020_uso_registradora': m0020,
  '0021_conexoes': m0021,
  '0022_rotinas': m0022,
  '0023_encerramento': m0023,
  '0024_urs_e_massa': m0024,
  '0025_prioridade_pelo_uso': m0025,
  '0026_peso_uso_e_criticos': m0026,
  '0027_massa_vinculada': m0027,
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
