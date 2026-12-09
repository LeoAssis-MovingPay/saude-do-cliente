import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Sugestao } from '@saude/contracts';
import { z } from 'zod';
import { type Chamador, ChamadorAtual, Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { DadosAprovacao, FiltroSugestoes, SugestoesService } from './sugestoes.service';

const CorpoSugestoes = z
  .union([Sugestao, z.array(Sugestao).max(1000)])
  .transform((v) => (Array.isArray(v) ? v : [v]));

@Controller('sugestoes')
export class SugestoesController {
  constructor(private readonly service: SugestoesService) {}

  @Post()
  @Escopos('sugestoes:write')
  criar(@Body(new ZodPipe(CorpoSugestoes)) itens: Sugestao[]) {
    return this.service.registrar(itens);
  }

  /** Pendentes (padrão) ou histórico: ?status=aprovada|rejeitada&tipo=&busca=&antes=&limite= */
  @Get()
  @Escopos('painel:read')
  listar(@Query(new ZodPipe(FiltroSugestoes)) f: FiltroSugestoes) {
    return this.service.listar(f);
  }

  /** Quantas há por situação e tipo: { pendente: { atrito: 3 }, aprovada: {...}, rejeitada: {...} } */
  @Get('contagem')
  @Escopos('painel:read')
  contagem() {
    return this.service.contagem();
  }

  @Post(':id/aprovar')
  @HttpCode(200)
  @Escopos('painel:write')
  aprovar(
    @Param('id') id: string,
    @Body(new ZodPipe(DadosAprovacao)) dados: DadosAprovacao,
    @ChamadorAtual() c: Chamador,
  ) {
    return this.service.aprovar(id, c.nome, dados);
  }

  @Post(':id/rejeitar')
  @HttpCode(200)
  @Escopos('painel:write')
  rejeitar(@Param('id') id: string, @ChamadorAtual() c: Chamador) {
    return this.service.rejeitar(id, c.nome);
  }
}
