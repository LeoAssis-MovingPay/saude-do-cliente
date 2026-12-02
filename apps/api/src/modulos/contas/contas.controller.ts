import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Req, Res } from '@nestjs/common';
import { AtualizarConta, AtualizarMinhaConta, Login, NovaConta, TrocarSenha } from '@saude/contracts';
import { type Chamador, ChamadorAtual, Escopos, Publico } from '../../comum/auth';
import { COOKIE_SESSAO, cookieSessao, hashToken, lerCookie } from '../../comum/sessao';
import { ZodPipe } from '../../comum/zod.pipe';
import { CONFIG, type Config } from '../../config/config';
import { ContasService } from './contas.service';

/** O mínimo do Fastify que usamos (o pacote de tipos não é dependência direta). */
interface Pedido {
  ip?: string;
  headers: Record<string, string | undefined>;
}
interface Resposta {
  header(nome: string, valor: string): unknown;
}

/** Login do painel (cookie de sessão) e a própria conta. */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly service: ContasService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  @Post('login')
  @HttpCode(200)
  @Publico()
  async login(
    @Body(new ZodPipe(Login)) l: Login,
    @Req() req: Pedido,
    @Res({ passthrough: true }) res: Resposta,
  ) {
    const r = await this.service.entrar(l.email, l.senha, req.ip ?? null, req.headers['user-agent'] ?? null);
    res.header('set-cookie', cookieSessao(r.token, r.maxAge, this.config.COOKIE_SEGURO));
    return r.conta;
  }

  @Post('sair')
  @HttpCode(200)
  @Publico()
  async sair(@Req() req: Pedido, @Res({ passthrough: true }) res: Resposta) {
    const t = lerCookie(req.headers.cookie, COOKIE_SESSAO);
    if (t) await this.service.sair(hashToken(t));
    res.header('set-cookie', cookieSessao('', 0, this.config.COOKIE_SEGURO));
    return { ok: true };
  }

  @Get('eu')
  @Escopos()
  eu(@ChamadorAtual() c: Chamador) {
    return this.service.eu(c);
  }

  @Put('eu')
  @Escopos()
  atualizarEu(@Body(new ZodPipe(AtualizarMinhaConta)) m: AtualizarMinhaConta, @ChamadorAtual() c: Chamador) {
    return this.service.atualizarEu(c, m);
  }

  @Put('eu/senha')
  @Escopos()
  trocarSenha(@Body(new ZodPipe(TrocarSenha)) t: TrocarSenha, @ChamadorAtual() c: Chamador) {
    return this.service.trocarSenha(c, t);
  }
}

/** Gerência de contas: só admin. */
@Controller('contas')
export class ContasController {
  constructor(private readonly service: ContasService) {}

  @Get()
  @Escopos('contas:admin')
  listar() {
    return this.service.listar();
  }

  @Post()
  @HttpCode(200)
  @Escopos('contas:admin')
  criar(@Body(new ZodPipe(NovaConta)) n: NovaConta, @ChamadorAtual() c: Chamador) {
    return this.service.criar(n, c);
  }

  @Put(':id')
  @Escopos('contas:admin')
  atualizar(
    @Param('id') id: string,
    @Body(new ZodPipe(AtualizarConta)) m: AtualizarConta,
    @ChamadorAtual() c: Chamador,
  ) {
    return this.service.atualizar(id, m, c);
  }

  @Post(':id/senha')
  @HttpCode(200)
  @Escopos('contas:admin')
  redefinirSenha(@Param('id') id: string) {
    return this.service.redefinirSenha(id);
  }

  @Post(':id/encerrar-sessoes')
  @HttpCode(200)
  @Escopos('contas:admin')
  encerrarSessoes(@Param('id') id: string, @ChamadorAtual() c: Chamador) {
    return this.service.encerrarSessoes(id, c);
  }
}
