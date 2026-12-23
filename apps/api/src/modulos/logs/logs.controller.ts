import { Body, Controller, Get, HttpCode, Inject, Post, Query } from '@nestjs/common';
import { EntradaLogs, LogsQuery, ResumoLogsQuery } from '@saude/contracts';
import { type Banco, logs } from '@saude/db';
import { type Chamador, ChamadorAtual, Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { BANCO } from '../../infra/infra.module';

/**
 * Logs (tela Logs): o Grok e as outras rotinas mandam o que rodaram e o que deu erro.
 * Grava com o token de ingest (o mesmo do WhatsApp/Jira/TPV); lê com painel:read.
 */
@Controller('logs')
export class LogsController {
  constructor(@Inject(BANCO) private readonly db: Banco) {}

  @Post()
  @HttpCode(200)
  @Escopos('ingest:write')
  async gravar(@Body(new ZodPipe(EntradaLogs)) e: EntradaLogs, @ChamadorAtual() quem: Chamador) {
    const n = await logs.gravar(
      this.db,
      e.itens.map((i) => ({ ...i, enviado_por: quem.nome })),
    );
    return { gravados: n };
  }

  @Get()
  @Escopos('painel:read')
  listar(@Query(new ZodPipe(LogsQuery)) q: LogsQuery) {
    return logs.listar(this.db, q);
  }

  @Get('resumo')
  @Escopos('painel:read')
  resumo(@Query(new ZodPipe(ResumoLogsQuery)) q: ResumoLogsQuery) {
    return logs.resumo(this.db, q.painel);
  }
}
