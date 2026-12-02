import { Controller, Get, Inject, Query } from '@nestjs/common';
import { type Banco, sync } from '@saude/db';
import type { Queue } from 'bullmq';
import { z } from 'zod';
import { Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { CONFIG, type Config } from '../../config/config';
import { BANCO, FILA_SYNC } from '../../infra/infra.module';

const Limite = z.object({ limite: z.coerce.number().int().min(1).max(500).default(50) });

/**
 * Situação do sync agendado (Chatwoot e Jira lidos pelo painel). Só números e datas, sem dados de cliente.
 * POST /sync/executar (rodar agora) fica para a fase 1.
 */
@Controller('sync')
export class SyncController {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(FILA_SYNC) private readonly fila: Queue,
  ) {}

  @Get('status')
  @Escopos('painel:read')
  async status() {
    const [resumo, agendamento, jobs] = await Promise.all([
      sync.resumoStatus(this.db, this.config.SYNC_FONTES),
      this.fila.getJobScheduler('sync-ciclo').catch(() => undefined),
      this.fila.getJobCounts('waiting', 'active', 'delayed', 'waiting-children', 'failed'),
    ]);
    const proxima = agendamento?.next ? new Date(agendamento.next).toISOString() : null;
    return {
      ativo: this.config.SYNC_ATIVO,
      simular: this.config.SYNC_SIMULAR,
      cron: this.config.SYNC_CRON,
      fuso: this.config.FUSO,
      proxima_execucao: this.config.SYNC_ATIVO ? proxima : null,
      sobreposicao_min: this.config.SYNC_SOBREPOSICAO_MIN,
      timeout_min: this.config.SYNC_TIMEOUT_MIN,
      ...resumo,
      fontes: resumo.fontes.map((f) => ({
        ...f,
        proxima_execucao: f.fonte === '_ciclo' || !this.config.SYNC_ATIVO ? null : proxima,
      })),
      jobs_pendentes: jobs,
    };
  }

  @Get('execucoes')
  @Escopos('painel:read')
  execucoes(@Query(new ZodPipe(Limite)) q: z.infer<typeof Limite>) {
    return sync.listarExecucoes(this.db, q.limite);
  }
}
