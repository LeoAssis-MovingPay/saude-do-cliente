import { Inject, Injectable } from '@nestjs/common';
import type { JobRecalcularMetricas, JobRecalcularSaude } from '@saude/contracts';
import type { Efeitos } from '@saude/ingestao';
import type { Queue } from 'bullmq';
import { FILA_METRICAS, FILA_SAUDE } from './infra.module';

/** Enfileira o que uma ingestão deixou para depois: métricas dos pares e saúde das entidades. */
@Injectable()
export class EfeitosService {
  constructor(
    @Inject(FILA_METRICAS) private readonly filaMetricas: Queue<JobRecalcularMetricas>,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue<JobRecalcularSaude>,
  ) {}

  async aplicar(e: Efeitos) {
    // blocos de 500 pares: jobs pequenos paralelizam melhor no worker
    for (let i = 0; i < e.pares.length; i += 500) {
      await this.filaMetricas.add(
        'recalcular',
        { pares: e.pares.slice(i, i + 500) },
        {
          removeOnComplete: 1000,
          removeOnFail: 5000,
          attempts: 5,
          backoff: { type: 'exponential', delay: 2000 },
        },
      );
    }
    // o job de métricas já pede a saúde dos afetados; aqui vai o que mudou sem mexer em métrica
    if (e.saude.usuarios.length || e.saude.empresas.length) {
      await this.filaSaude.add('recalcular', { usuarios: e.saude.usuarios, empresas: e.saude.empresas });
    }
  }
}
