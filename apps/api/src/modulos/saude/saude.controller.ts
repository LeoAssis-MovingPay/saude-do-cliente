import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { LookupQuery, LoteLookup, MudancasQuery } from '@saude/contracts';
import { z } from 'zod';
import { type Chamador, ChamadorAtual, Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { SaudeService } from './saude.service';

const PedidoRecalculo = z
  .object({
    /** 0 = só a saúde (a partir das métricas que já existem). >0 = refaz também as métricas desses dias. */
    metricas_dias: z.coerce.number().int().min(0).max(365).default(0),
  })
  .default({});

@Controller('saude')
export class SaudeController {
  constructor(private readonly service: SaudeService) {}

  @Get('lookup')
  @Escopos('saude:read')
  lookup(@Query(new ZodPipe(LookupQuery)) q: LookupQuery) {
    return this.service.lookup(q);
  }

  @Post('lote')
  @HttpCode(200)
  @Escopos('saude:read')
  lote(@Body(new ZodPipe(LoteLookup)) corpo: z.infer<typeof LoteLookup>) {
    return this.service.lote(corpo.telefones);
  }

  @Get('mudancas')
  @Escopos('saude:read')
  mudancas(@Query(new ZodPipe(MudancasQuery)) q: z.infer<typeof MudancasQuery>) {
    return this.service.mudancas(q.desde);
  }

  /**
   * Botão "Recalcular saúde" (tela Logs): recalcula a saúde de todas as empresas e usuários agora, sem
   * esperar dado novo nem a rodada das 08:00. Com metricas_dias, refaz antes as métricas diárias do período.
   */
  @Post('recalcular')
  @HttpCode(200)
  @Escopos('painel:write')
  recalcular(
    @Body(new ZodPipe(PedidoRecalculo)) p: z.infer<typeof PedidoRecalculo>,
    @ChamadorAtual() c: Chamador,
  ) {
    return this.service.recalcularTudo(p.metricas_dias, c.nome);
  }

  /** Andamento do recálculo: jobs que ainda faltam nas filas de métricas e de saúde. */
  @Get('recalcular')
  @Escopos('painel:read')
  andamento() {
    return this.service.andamentoRecalculo();
  }
}
