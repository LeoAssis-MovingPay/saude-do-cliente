import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { LookupQuery, LoteLookup, MudancasQuery } from '@saude/contracts';
import type { z } from 'zod';
import { Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { SaudeService } from './saude.service';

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
}
