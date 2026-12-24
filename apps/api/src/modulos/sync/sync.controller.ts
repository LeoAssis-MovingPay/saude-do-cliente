import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { type Banco, painel, sync } from '@saude/db';
import { diaLocal, somarMeses, ultimoMesFechado } from '@saude/score-engine';
import type { Queue } from 'bullmq';
import { z } from 'zod';
import { Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { CONFIG, type Config } from '../../config/config';
import { BANCO, FILA_SYNC } from '../../infra/infra.module';
import { avaliarIntegracoes } from '../painel/integracoes';

const FonteSaude = z.object({ fonte: z.enum(['whatsapp', 'jira', 'tpv', 'sync']) });
const DiasParado = z.object({ dias: z.coerce.number().int().min(1).max(90).default(3) });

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

  /**
   * Saúde de uma fonte (tela Logs → botão da fonte): a luz do rodapé com o motivo, últimos lotes (o que
   * entrou, duplicou e foi rejeitado), totais de 24 h e 7 dias, rejeitados recentes com o erro e o que está
   * parado há mais de `dias` (tickets abertos sem atualização do Jira, atendimentos abertos sem mensagem).
   */
  @Get('saude/:fonte')
  @Escopos('painel:read')
  async saude(
    @Param(new ZodPipe(FonteSaude)) p: z.infer<typeof FonteSaude>,
    @Query(new ZodPipe(DiasParado)) q: z.infer<typeof DiasParado>,
  ) {
    const [dados, d] = await Promise.all([
      sync.saudeFonte(this.db, p.fonte, q.dias),
      painel.dadosIntegracoes(this.db),
    ]);
    const agora = new Date();
    const hoje = diaLocal(agora, this.config.FUSO);
    const mesFechado = ultimoMesFechado(new Date(`${hoje}T12:00:00Z`));
    const luzes = avaliarIntegracoes({
      agora,
      conexoes: d.conexoes,
      lotes: d.lotes,
      tpv: d.tpv,
      mesFechado,
      mesAnterior: somarMeses(mesFechado, -1),
      diaDoMes: Number(hoje.slice(8, 10)),
      ciclo: d.ciclo,
      syncAtivo: this.config.SYNC_ATIVO,
    });
    return { ...dados, integracao: luzes.find((l) => l.id === p.fonte) ?? null };
  }
}
