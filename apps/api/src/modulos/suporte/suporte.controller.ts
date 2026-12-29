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
  Put,
  Query,
} from '@nestjs/common';
import {
  AtualizacaoDemanda,
  AtualizacaoImpedimento,
  AtualizacaoMassa,
  ComentarioDemanda,
  ContextoPronto,
  DemandasQuery,
  FotoConversas,
  ImpedimentosQuery,
  LeituraAvisos,
  NovaDemanda,
  NovaDsmm,
  NovoImpedimento,
  NovoMembroEquipe,
  RegrasSuporte,
  RevisaoPronta,
  StatusDemanda,
  TelefoneEquipe,
  VinculoImpedimento,
} from '@saude/contracts';
import { type Banco, regrasSuporte, suporte } from '@saude/db';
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
  async demandas(@Query(new ZodPipe(DemandasQuery)) q: DemandasQuery, @ChamadorAtual() quem: Chamador) {
    const status = q.status
      ?.split(',')
      .map((s) => s.trim())
      .filter((s): s is StatusDemanda => StatusDemanda.safeParse(s).success);
    const dono = q.dono === 'eu' ? (quem.conta?.id ?? '_ninguem') : q.dono;
    return this.service.comLinks(await suporte.listarDemandas(this.db, { ...q, status, dono }));
  }

  @Get('demandas/:id')
  @Escopos('painel:read')
  async demanda(@Param('id') id: string) {
    const d = await suporte.obterDemanda(this.db, id);
    if (!d) throw new NotFoundException({ erro: 'demanda_inexistente' });
    return (await this.service.comLinks([d]))[0];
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

  // ---------- Contexto pelo Grok ----------
  @Post('demandas/:id/contexto/pedir')
  @HttpCode(200)
  @Escopos('suporte:write')
  pedirContexto(@Param('id') id: string, @ChamadorAtual() quem: Chamador) {
    return this.service.pedirContexto(id, quem);
  }

  /** Só a rotina do grok-servidor usa. */
  @Post('demandas/:id/contexto')
  @HttpCode(200)
  @Escopos('suporte:write')
  contexto(
    @Param('id') id: string,
    @Body(new ZodPipe(ContextoPronto)) c: ContextoPronto,
    @ChamadorAtual() quem: Chamador,
  ) {
    return this.service.gravarContexto(id, c, quem);
  }

  // ---------- DSMM ----------
  /** Contexto de quem vai abrir a DSMM: rascunho preenchido, parecidas e tickets abertos da empresa. */
  @Get('demandas/:id/dsmm')
  @Escopos('painel:read')
  rascunho(@Param('id') id: string) {
    return this.service.rascunhoDsmm(id);
  }

  @Post('demandas/:id/dsmm')
  @HttpCode(200)
  @Escopos('suporte:write')
  abrirDsmm(
    @Param('id') id: string,
    @Body(new ZodPipe(NovaDsmm)) d: NovaDsmm,
    @ChamadorAtual() quem: Chamador,
  ) {
    return this.service.abrirDsmm(id, d, quem);
  }

  // ---------- Sem resposta ----------
  @Get('sem-resposta')
  @Escopos('painel:read')
  semResposta() {
    return this.service.semResposta();
  }

  @Post('sem-resposta/:ref/dispensar')
  @HttpCode(200)
  @Escopos('suporte:write')
  dispensar(@Param('ref') ref: string, @ChamadorAtual() quem: Chamador) {
    return this.service.dispensarConversa(ref, quem);
  }

  @Post('sem-resposta/:ref/demanda')
  @HttpCode(200)
  @Escopos('suporte:write')
  virarDemanda(@Param('ref') ref: string, @ChamadorAtual() quem: Chamador) {
    return this.service.conversaViraDemanda(ref, quem);
  }

  @Post('sem-resposta/:ref/reabrir')
  @HttpCode(200)
  @Escopos('suporte:write')
  reabrir(@Param('ref') ref: string) {
    return this.service.reabrirConversa(ref);
  }

  // ---------- Encerramento ----------
  @Post('demandas/:id/manter')
  @HttpCode(200)
  @Escopos('suporte:write')
  manter(@Param('id') id: string, @ChamadorAtual() quem: Chamador) {
    return this.service.manterDemanda(id, quem);
  }

  @Post('regras/encerrar')
  @HttpCode(200)
  @Escopos('suporte:write')
  encerrarAgora(@ChamadorAtual() quem: Chamador) {
    return this.service.encerrarAgora(quem);
  }

  /** Só a rotina `encerrar` do grok-servidor usa. */
  @Get('revisao')
  @Escopos('suporte:write')
  revisao() {
    return this.service.entradaDaRevisao();
  }

  @Post('revisao')
  @HttpCode(200)
  @Escopos('suporte:write')
  gravarRevisao(@Body(new ZodPipe(RevisaoPronta)) r: RevisaoPronta, @ChamadorAtual() quem: Chamador) {
    return this.service.gravarRevisao(r, quem);
  }

  // ---------- Rotinas (luzes do rodapé e da tela de Logs do Suporte) ----------
  @Get('rotinas')
  @Escopos('painel:read')
  rotinas() {
    return this.service.rotinas();
  }

  // ---------- Regras (todo o time vê; só admin muda) ----------
  @Get('regras')
  @Escopos('painel:read')
  regras() {
    return this.service.regras();
  }

  @Put('regras')
  @Escopos('painel:write')
  salvarRegras(@Body(new ZodPipe(RegrasSuporte)) r: RegrasSuporte, @ChamadorAtual() quem: Chamador) {
    return this.service.salvarRegras(r, quem);
  }

  @Post('regras/rodar')
  @HttpCode(200)
  @Escopos('suporte:write')
  rodar(@ChamadorAtual() quem: Chamador) {
    return this.service.rodarAgora(quem);
  }

  @Post('regras/equipe')
  @HttpCode(200)
  @Escopos('painel:write')
  incluir(@Body(new ZodPipe(NovoMembroEquipe)) m: NovoMembroEquipe, @ChamadorAtual() quem: Chamador) {
    return this.service.incluirNaEquipe(m, quem);
  }

  @Post('regras/equipe/tirar')
  @HttpCode(200)
  @Escopos('painel:write')
  tirar(@Body(new ZodPipe(TelefoneEquipe)) t: TelefoneEquipe, @ChamadorAtual() quem: Chamador) {
    return this.service.tirarDaEquipe(t.telefone, quem);
  }

  @Post('regras/equipe/descartar')
  @HttpCode(200)
  @Escopos('painel:write')
  async descartar(@Body(new ZodPipe(TelefoneEquipe)) t: TelefoneEquipe) {
    await regrasSuporte.descartarCandidato(this.db, t.telefone);
    return { ok: true };
  }

  // ---------- Rotina do grok-servidor ----------
  /** Antes de ler: telefones da equipe, assuntos já usados e o que já está aberto por conversa. */
  @Get('rotina')
  @Escopos('suporte:write')
  rotina() {
    return this.service.entradaDaRotina();
  }

  @Post('conversas')
  @HttpCode(200)
  @Escopos('suporte:write')
  async foto(@Body(new ZodPipe(FotoConversas)) f: FotoConversas) {
    await this.service.gravarFoto(f);
    return { ok: true, conversas: f.conversas.length };
  }

  // ---------- Meu dia ----------
  @Get('meu-dia')
  @Escopos('painel:read')
  meuDia(@ChamadorAtual() quem: Chamador) {
    return suporte.meuDia(this.db, { id: quem.conta?.id ?? '_ninguem', nome: quem.nome });
  }

  // ---------- Problema em massa ----------
  @Get('massa/:id/dsmm')
  @Escopos('painel:read')
  rascunhoMassa(@Param('id') id: string) {
    return this.service.rascunhoDsmmMassa(id);
  }

  @Post('massa/:id/dsmm')
  @HttpCode(200)
  @Escopos('suporte:write')
  abrirDsmmMassa(
    @Param('id') id: string,
    @Body(new ZodPipe(NovaDsmm)) d: NovaDsmm,
    @ChamadorAtual() quem: Chamador,
  ) {
    return this.service.abrirDsmmMassa(id, d, quem);
  }

  @Get('massa')
  @Escopos('painel:read')
  massa() {
    return suporte.listarMassa(this.db);
  }

  @Patch('massa/:id')
  @Escopos('suporte:write')
  atualizarMassa(
    @Param('id') id: string,
    @Body(new ZodPipe(AtualizacaoMassa)) m: AtualizacaoMassa,
    @ChamadorAtual() quem: Chamador,
  ) {
    return this.service.atualizarMassa(id, m, quem);
  }

  // ---------- Avisos ----------
  @Get('avisos')
  @Escopos('painel:read')
  avisos(@ChamadorAtual() quem: Chamador) {
    return quem.conta ? suporte.avisosDaConta(this.db, quem.conta.id) : [];
  }

  @Post('avisos/ler')
  @HttpCode(200)
  @Escopos('painel:read')
  async ler(@Body(new ZodPipe(LeituraAvisos)) l: LeituraAvisos, @ChamadorAtual() quem: Chamador) {
    if (quem.conta) await suporte.lerAvisos(this.db, quem.conta.id, l.ids);
    return { ok: true };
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
