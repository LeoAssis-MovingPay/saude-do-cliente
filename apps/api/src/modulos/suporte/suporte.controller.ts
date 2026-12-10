import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  AtualizacaoDemanda,
  AtualizacaoImpedimento,
  ComentarioDemanda,
  DemandasQuery,
  ImpedimentosQuery,
  NovaDemanda,
  NovoImpedimento,
  StatusDemanda,
  VinculoImpedimento,
} from '@saude/contracts';
import { type Banco, suporte } from '@saude/db';
import { type Chamador, ChamadorAtual, Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { BANCO } from '../../infra/infra.module';
import { SuporteService } from './suporte.service';

/**
 * Modo Suporte: demandas (Fila, Triagem, Detalhe) e impedimentos internos.
 * Lê com painel:read; escreve com suporte:write — todo o time (login do painel) e o token do Grok/Slack,
 * se ele tiver esse escopo. O que chega por token cai na Triagem.
 */
@Controller('suporte')
export class SuporteController {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    private readonly service: SuporteService,
  ) {}

  @Get('resumo')
  @Escopos('painel:read')
  resumo(@ChamadorAtual() quem: Chamador) {
    return suporte.resumo(this.db, quem.conta?.id ?? null);
  }

  @Get('equipe')
  @Escopos('painel:read')
  equipe() {
    return suporte.equipe(this.db);
  }

  // ---------- Demandas ----------
  @Get('demandas')
  @Escopos('painel:read')
  demandas(@Query(new ZodPipe(DemandasQuery)) q: DemandasQuery, @ChamadorAtual() quem: Chamador) {
    const status = q.status
      ?.split(',')
      .map((s) => s.trim())
      .filter((s): s is StatusDemanda => StatusDemanda.safeParse(s).success);
    const dono = q.dono === 'eu' ? (quem.conta?.id ?? '_ninguem') : q.dono;
    return suporte.listarDemandas(this.db, { ...q, status, dono });
  }

  @Get('demandas/:id')
  @Escopos('painel:read')
  async demanda(@Param('id') id: string) {
    const d = await suporte.obterDemanda(this.db, id);
    if (!d) throw new NotFoundException({ erro: 'demanda_inexistente' });
    return d;
  }

  @Post('demandas')
  @HttpCode(200)
  @Escopos('suporte:write')
  criar(@Body(new ZodPipe(NovaDemanda)) d: NovaDemanda, @ChamadorAtual() quem: Chamador) {
    return this.service.criarDemanda(d, quem);
  }

  @Patch('demandas/:id')
  @Escopos('suporte:write')
  atualizar(
    @Param('id') id: string,
    @Body(new ZodPipe(AtualizacaoDemanda)) m: AtualizacaoDemanda,
    @ChamadorAtual() quem: Chamador,
  ) {
    return this.service.atualizarDemanda(id, m, quem);
  }

  @Post('demandas/:id/comentarios')
  @HttpCode(200)
  @Escopos('suporte:write')
  comentar(
    @Param('id') id: string,
    @Body(new ZodPipe(ComentarioDemanda)) c: ComentarioDemanda,
    @ChamadorAtual() quem: Chamador,
  ) {
    return this.service.comentar(id, c.texto, quem);
  }

  // ---------- Impedimentos ----------
  @Get('impedimentos')
  @Escopos('painel:read')
  impedimentos(@Query(new ZodPipe(ImpedimentosQuery)) q: ImpedimentosQuery) {
    return suporte.listarImpedimentos(this.db, q.status, q.limite);
  }

  @Get('impedimentos/indicadores')
  @Escopos('painel:read')
  indicadores() {
    return suporte.indicadoresImpedimentos(this.db);
  }

  @Get('impedimentos/recorrencia')
  @Escopos('painel:read')
  recorrencia() {
    return suporte.recorrencia(this.db);
  }

  @Post('impedimentos')
  @HttpCode(200)
  @Escopos('suporte:write')
  criarImpedimento(@Body(new ZodPipe(NovoImpedimento)) i: NovoImpedimento, @ChamadorAtual() quem: Chamador) {
    return this.service.criarImpedimento(i, quem);
  }

  @Patch('impedimentos/:id')
  @Escopos('suporte:write')
  atualizarImpedimento(
    @Param('id') id: string,
    @Body(new ZodPipe(AtualizacaoImpedimento)) m: AtualizacaoImpedimento,
    @ChamadorAtual() quem: Chamador,
  ) {
    return this.service.atualizarImpedimento(id, m, quem);
  }

  @Post('impedimentos/:id/demandas')
  @HttpCode(200)
  @Escopos('suporte:write')
  vincular(
    @Param('id') id: string,
    @Body(new ZodPipe(VinculoImpedimento)) v: VinculoImpedimento,
    @ChamadorAtual() quem: Chamador,
  ) {
    return this.service.vincular(id, v.demanda_id, quem);
  }

  @Delete('impedimentos/:id/demandas/:demandaId')
  @Escopos('suporte:write')
  desvincular(
    @Param('id') id: string,
    @Param('demandaId') demandaId: string,
    @ChamadorAtual() quem: Chamador,
  ) {
    return this.service.desvincular(id, demandaId, quem);
  }
}
