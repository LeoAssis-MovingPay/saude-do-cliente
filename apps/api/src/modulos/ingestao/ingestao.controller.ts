import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { LoteJira, LoteWhatsapp } from '@saude/contracts';
import { Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { IngestaoService } from './ingestao.service';

@Controller('ingest')
export class IngestaoController {
  constructor(private readonly service: IngestaoService) {}

  @Post('whatsapp')
  @HttpCode(200)
  @Escopos('ingest:write')
  whatsapp(@Body(new ZodPipe(LoteWhatsapp)) lote: LoteWhatsapp) {
    return this.service.ingerirWhatsapp(lote);
  }

  @Post('jira')
  @HttpCode(200)
  @Escopos('ingest:write')
  jira(@Body(new ZodPipe(LoteJira)) lote: LoteJira) {
    return this.service.ingerirJira(lote);
  }
}
