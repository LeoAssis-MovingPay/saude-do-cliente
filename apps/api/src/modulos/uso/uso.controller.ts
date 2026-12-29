import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put } from '@nestjs/common';
import {
  AndamentoRotina,
  ExcecaoUso,
  LoteConexoes,
  LoteRegistradora,
  LoteUso,
  PedirRotina,
  SalvarRegras,
  SimularUso,
} from '@saude/contracts';
import { type Chamador, ChamadorAtual, Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { CriticosService } from './criticos.service';
import { RegrasService } from './regras.service';
import { RotinasService } from './rotinas.service';
import { UsoService } from './uso.service';

/** Uso do sistema e registradora (entrada da rotina do servidor e telas) e a página Regras (só admin). */
@Controller()
export class UsoController {
  constructor(
    private readonly service: UsoService,
    private readonly regrasService: RegrasService,
    private readonly rotinas: RotinasService,
    private readonly criticos: CriticosService,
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
  async ingerirRegistradora(@Body(new ZodPipe(LoteRegistradora)) lote: LoteRegistradora) {
    const { ids, ...r } = await this.service.ingerirRegistradora(lote);
    return { ...r, demandas_abertas: await this.criticos.registradora(ids) };
  }

  /** Situação da conexão com o MySQL e o MongoDB, contada pelo grok-servidor (cartões da tela Logs). */
  @Post('ingest/conexoes')
  @HttpCode(200)
  @Escopos('ingest:write')
  conexoes(@Body(new ZodPipe(LoteConexoes)) lote: LoteConexoes) {
    return this.service.ingerirConexoes(lote);
  }

  // ---------- Atualizações pedidas na tela Logs ----------
  @Get('painel/rotinas')
  @Escopos('painel:read')
  listarRotinas() {
    return this.rotinas.listar();
  }

  @Post('painel/rotinas/rodar')
  @HttpCode(200)
  @Escopos('painel:write')
  pedirRotina(@Body(new ZodPipe(PedirRotina)) p: PedirRotina, @ChamadorAtual() quem: Chamador) {
    return this.rotinas.pedir(p, quem);
  }

  @Get('ingest/rotinas')
  @Escopos('ingest:write')
  pedidos() {
    return this.rotinas.pedidos();
  }

  @Post('ingest/rotinas')
  @HttpCode(200)
  @Escopos('ingest:write')
  andamento(@Body(new ZodPipe(AndamentoRotina)) a: AndamentoRotina) {
    return this.rotinas.andamento(a);
  }

  @Get('painel/registradora')
  @Escopos('painel:read')
  registradora() {
    return this.service.registradoraDaCarteira();
  }

  /** Página de URs de uma empresa. */
  @Get('painel/empresas/:id/registradora')
  @Escopos('painel:read')
  async ursDaEmpresa(@Param('id') id: string) {
    const r = await this.service.paginaDeUrs(id);
    if (!r) throw new NotFoundException({ erro: 'empresa_nao_encontrada' });
    return r;
  }

  /** As regras em vigor, para a página que explica a conta a todo mundo. */
  @Get('painel/regras/em-vigor')
  @Escopos('painel:read')
  regrasEmVigor() {
    return this.regrasService.emVigor();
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
