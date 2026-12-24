import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import {
  ExcecaoUso,
  LoteConexoes,
  LoteRegistradora,
  LoteUso,
  SalvarRegras,
  SimularUso,
} from '@saude/contracts';
import { type Chamador, ChamadorAtual, Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { RegrasService } from './regras.service';
import { UsoService } from './uso.service';

/** Uso do sistema e registradora (entrada da rotina do servidor e telas) e a página Regras (só admin). */
@Controller()
export class UsoController {
  constructor(
    private readonly service: UsoService,
    private readonly regrasService: RegrasService,
  ) {}

  @Post('ingest/uso')
  @HttpCode(200)
  @Escopos('ingest:write')
  ingerirUso(@Body(new ZodPipe(LoteUso)) lote: LoteUso) {
    return this.service.ingerirUso(lote);
  }

  @Post('ingest/registradora')
  @HttpCode(200)
  @Escopos('ingest:write')
  ingerirRegistradora(@Body(new ZodPipe(LoteRegistradora)) lote: LoteRegistradora) {
    return this.service.ingerirRegistradora(lote);
  }

  /** Situação da conexão com o MySQL e o MongoDB, contada pelo grok-servidor (cartões da tela Logs). */
  @Post('ingest/conexoes')
  @HttpCode(200)
  @Escopos('ingest:write')
  conexoes(@Body(new ZodPipe(LoteConexoes)) lote: LoteConexoes) {
    return this.service.ingerirConexoes(lote);
  }

  @Get('painel/registradora')
  @Escopos('painel:read')
  registradora() {
    return this.service.registradoraDaCarteira();
  }

  // ---------- Regras: só quem pode escrever no painel (admin) enxerga ----------
  @Get('painel/regras')
  @Escopos('painel:write')
  regras() {
    return this.regrasService.ler();
  }

  @Put('painel/regras')
  @Escopos('painel:write')
  salvar(@Body(new ZodPipe(SalvarRegras)) r: SalvarRegras, @ChamadorAtual() quem: Chamador) {
    return this.regrasService.salvar(r, quem.nome);
  }

  @Post('painel/regras/simular')
  @HttpCode(200)
  @Escopos('painel:write')
  simular(@Body(new ZodPipe(SimularUso)) s: SimularUso) {
    return this.regrasService.simular(s);
  }

  @Post('painel/regras/excecoes-uso')
  @HttpCode(200)
  @Escopos('painel:write')
  excecao(@Body(new ZodPipe(ExcecaoUso)) x: ExcecaoUso, @ChamadorAtual() quem: Chamador) {
    return this.regrasService.salvarExcecao(x, quem.nome);
  }

  @Delete('painel/regras/excecoes-uso/:empresa')
  @Escopos('painel:write')
  removerExcecao(@Param('empresa') empresa: string) {
    return this.regrasService.removerExcecao(empresa);
  }
}
