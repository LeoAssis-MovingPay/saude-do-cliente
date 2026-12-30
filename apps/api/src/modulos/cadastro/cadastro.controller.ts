import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import {
  ConfirmacaoExclusao,
  EmpresaEntrada,
  FiltroPendencias,
  GrupoEntrada,
  ImportacaoCsv,
  LoteEntrada,
  LoteUsuarios,
  ResolverPendencias,
  SyncContatosChatwoot,
  SyncGruposChatwoot,
  UsuarioEntrada,
  VincularUsuarios,
} from '@saude/contracts';
import { z } from 'zod';
import { type Chamador, ChamadorAtual, Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { CadastroService } from './cadastro.service';
import { EntradaService } from './entrada.service';

const AssociarGrupo = GrupoEntrada.omit({ jid: true });

@Controller('cadastro')
export class CadastroController {
  constructor(
    private readonly service: CadastroService,
    private readonly entrada: EntradaService,
  ) {}

  // ---------- Entrada de clientes (rota única) e pendências ----------
  @Post('entrada')
  @HttpCode(200)
  @Escopos('cadastro:write')
  entradaLote(@Body(new ZodPipe(LoteEntrada)) b: LoteEntrada) {
    return this.entrada.processar(b);
  }

  @Get('pendencias')
  @Escopos('painel:read')
  pendencias(@Query(new ZodPipe(FiltroPendencias)) f: FiltroPendencias) {
    return this.entrada.listar(f);
  }

  @Post('pendencias/resolver')
  @HttpCode(200)
  @Escopos('painel:write')
  resolverPendencias(
    @Body(new ZodPipe(ResolverPendencias)) b: ResolverPendencias,
    @ChamadorAtual() c: Chamador,
  ) {
    return this.entrada.resolver(b, c.nome);
  }

  @Post('pendencias/varrer')
  @HttpCode(200)
  @Escopos('painel:write')
  varrerPendencias(@ChamadorAtual() c: Chamador) {
    return this.entrada.varrer(c.nome);
  }

  // ---------- Empresas ----------
  @Get('empresas')
  @Escopos('painel:read')
  empresas(@Query('busca') busca?: string, @Query('inativas') inativas?: string) {
    return this.service.listarEmpresas(busca, inativas === 'true');
  }

  @Post('empresas')
  @Escopos('painel:write')
  criarEmpresa(@Body(new ZodPipe(EmpresaEntrada)) e: EmpresaEntrada) {
    return this.service.criarEmpresa(e);
  }

  @Put('empresas/:id')
  @Escopos('painel:write')
  atualizarEmpresa(@Param('id') id: string, @Body(new ZodPipe(EmpresaEntrada)) e: EmpresaEntrada) {
    return this.service.atualizarEmpresa(id, e);
  }

  @Post('empresas/:id/usuarios')
  @HttpCode(200)
  @Escopos('painel:write')
  vincularUsuarios(
    @Param('id') id: string,
    @Body(new ZodPipe(VincularUsuarios)) b: VincularUsuarios,
    @ChamadorAtual() c: Chamador,
  ) {
    return this.service.vincularUsuarios(id, b.usuario_ids, c.nome);
  }

  @Delete('empresas/:id')
  @Escopos('painel:write')
  excluirEmpresa(
    @Param('id') id: string,
    @Body(new ZodPipe(ConfirmacaoExclusao)) b: ConfirmacaoExclusao,
    @ChamadorAtual() c: Chamador,
  ) {
    return this.service.excluirEmpresa(id, b.confirmacao, c.nome);
  }

  // ---------- Usuários ----------
  @Get('usuarios')
  @Escopos('painel:read')
  usuarios(
    @Query('empresa_id') empresa_id?: string,
    @Query('busca') busca?: string,
    @Query('sem_chatwoot') sem?: string,
  ) {
    return this.service.listarUsuarios({ empresa_id, busca, sem_chatwoot: sem === 'true' });
  }

  @Post('usuarios')
  @Escopos('painel:write')
  criarUsuario(@Body(new ZodPipe(UsuarioEntrada)) u: UsuarioEntrada) {
    return this.service.criarUsuario(u);
  }

  @Put('usuarios/:id')
  @Escopos('painel:write')
  atualizarUsuario(@Param('id') id: string, @Body(new ZodPipe(UsuarioEntrada)) u: UsuarioEntrada) {
    return this.service.atualizarUsuario(id, u);
  }

  @Delete('usuarios/:id')
  @Escopos('painel:write')
  excluirUsuario(
    @Param('id') id: string,
    @Body(new ZodPipe(ConfirmacaoExclusao)) b: ConfirmacaoExclusao,
    @ChamadorAtual() c: Chamador,
  ) {
    return this.service.excluirUsuario(id, b.confirmacao, c.nome);
  }

  // ---------- Grupos ----------
  @Get('grupos')
  @Escopos('painel:read')
  grupos(@Query('pendentes') pendentes?: string) {
    return this.service.listarGrupos(pendentes === 'true');
  }

  @Put('grupos/:jid')
  @Escopos('painel:write')
  associarGrupo(
    @Param('jid') jid: string,
    @Body(new ZodPipe(AssociarGrupo)) g: z.infer<typeof AssociarGrupo>,
  ) {
    return this.service.salvarGrupo({ ...g, jid });
  }

  // ---------- Planilhas ----------
  @Post('importar/empresas')
  @HttpCode(200)
  @Escopos('painel:write')
  importarEmpresas(@Body(new ZodPipe(ImportacaoCsv)) b: ImportacaoCsv) {
    return this.service.importarEmpresas(b.csv, b.simular);
  }

  @Post('importar/usuarios')
  @HttpCode(200)
  @Escopos('painel:write')
  importarUsuarios(@Body(new ZodPipe(ImportacaoCsv)) b: ImportacaoCsv) {
    return this.service.importarUsuarios(b.csv, b.simular);
  }

  // ---------- Grok ----------
  @Post('usuarios/lote')
  @HttpCode(200)
  @Escopos('cadastro:write')
  usuariosLote(@Body(new ZodPipe(LoteUsuarios)) b: LoteUsuarios) {
    return this.service.importarUsuariosLote(b.usuarios, b.simular);
  }

  @Post('chatwoot/contatos')
  @HttpCode(200)
  @Escopos('cadastro:write')
  contatosChatwoot(@Body(new ZodPipe(SyncContatosChatwoot)) b: SyncContatosChatwoot) {
    return this.service.sincronizarContatos(b);
  }

  @Post('chatwoot/grupos')
  @HttpCode(200)
  @Escopos('cadastro:write')
  gruposChatwoot(@Body(new ZodPipe(SyncGruposChatwoot)) b: SyncGruposChatwoot) {
    return this.service.sincronizarGrupos(b);
  }
}
