import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { DB } from './tipos';

// bigint (int8) e numeric vêm como string no pg; aqui os valores cabem em number.
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));
// date fica como string YYYY-MM-DD (sem conversão de fuso).
pg.types.setTypeParser(1082, (v) => v);

export type Banco = Kysely<DB>;

export interface OpcoesConexao {
  url: string;
  /** Conexões no pool. API e worker podem usar valores diferentes. */
  maxConexoes?: number;
  aplicacao?: string;
}

export function criarBanco({ url, maxConexoes = 10, aplicacao = 'saude-clientes' }: OpcoesConexao): Banco {
  const pool = new pg.Pool({ connectionString: url, max: maxConexoes, application_name: aplicacao });
  return new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
}
