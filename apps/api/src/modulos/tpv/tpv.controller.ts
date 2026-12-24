import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ConfigTpv, ExcecaoTpv, LoteTpv, NiveisTpv } from '@saude/contracts';
import { type Chamador, ChamadorAtual, Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { TpvService } from './tpv.service';

/** TPV por empresa (entrada do Grok/sync) e as regras de nível e prioridade (tela Níveis de TPV). */
@Controller()
export class TpvController {
  constructor(private readonly service: TpvService) {}

  @Post('ingest/tpv')
  @HttpCode(200)
  @Escopos('ingest:write')
  ingerir(@Body(new ZodPipe(LoteTpv)) lote: LoteTpv) {
    return this.service.ingerir(lote);
  }

  @Get('painel/tpv')
  @Escopos('painel:read')
  painel() {
    return this.service.painel();
  }

  @Get('painel/tpv/carteira')
  @Escopos('painel:read')
  carteira() {
    return this.service.carteira();
  }

  @Put('painel/tpv/niveis')
  @Escopos('painel:write')
  niveis(@Body(new ZodPipe(NiveisTpv)) n: NiveisTpv) {
    return this.service.salvarNiveis(n);
  }

  @Put('painel/tpv/config')
  @Escopos('painel:write')
  config(@Body(new ZodPipe(ConfigTpv)) c: ConfigTpv, @ChamadorAtual() quem: Chamador) {
    return this.service.salvarConfig(c, quem.nome);
  }

  @Post('painel/tpv/excecoes')
  @HttpCode(200)
  @Escopos('painel:write')
  excecao(@Body(new ZodPipe(ExcecaoTpv)) x: ExcecaoTpv, @ChamadorAtual() quem: Chamador) {
    return this.service.salvarExcecao(x, quem.nome);
  }

  @Delete('painel/tpv/excecoes/:empresa')
  @Escopos('painel:write')
  removerExcecao(@Param('empresa') empresa: string) {
    return this.service.removerExcecao(empresa);
  }
}
