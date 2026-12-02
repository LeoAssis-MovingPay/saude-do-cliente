import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { FILAS } from '@saude/contracts';
import { type Banco, criarBanco } from '@saude/db';
import { Queue } from 'bullmq';
import { CONFIG, type Config, carregarConfig } from '../config/config';

export const BANCO = Symbol('BANCO');
export const FILA_METRICAS = Symbol('FILA_METRICAS');
export const FILA_SAUDE = Symbol('FILA_SAUDE');
export const FILA_SYNC = Symbol('FILA_SYNC');

function conexaoRedis(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    password: u.password || undefined,
    maxRetriesPerRequest: null,
  };
}

/** Configuração, banco e filas: disponíveis para todos os módulos. */
@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: () => carregarConfig() },
    {
      provide: BANCO,
      inject: [CONFIG],
      useFactory: (c: Config) =>
        criarBanco({ url: c.DATABASE_URL, maxConexoes: c.DB_MAX_CONEXOES, aplicacao: 'api' }),
    },
    {
      provide: FILA_METRICAS,
      inject: [CONFIG],
      useFactory: (c: Config) => new Queue(FILAS.metricas, { connection: conexaoRedis(c.REDIS_URL) }),
    },
    {
      provide: FILA_SAUDE,
      inject: [CONFIG],
      useFactory: (c: Config) => new Queue(FILAS.saude, { connection: conexaoRedis(c.REDIS_URL) }),
    },
    {
      provide: FILA_SYNC,
      inject: [CONFIG],
      useFactory: (c: Config) => new Queue(FILAS.sync, { connection: conexaoRedis(c.REDIS_URL) }),
    },
  ],
  exports: [CONFIG, BANCO, FILA_METRICAS, FILA_SAUDE, FILA_SYNC],
})
export class InfraModule implements OnApplicationShutdown {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(FILA_METRICAS) private readonly filaMetricas: Queue,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue,
    @Inject(FILA_SYNC) private readonly filaSync: Queue,
  ) {}

  async onApplicationShutdown() {
    await Promise.allSettled([
      this.filaMetricas.close(),
      this.filaSaude.close(),
      this.filaSync.close(),
      this.db.destroy(),
    ]);
  }
}
