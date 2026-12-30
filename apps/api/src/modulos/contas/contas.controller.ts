import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Req, Res } from '@nestjs/common';
import {
  AtualizarConta,
  AtualizarMinhaConta,
  EnviarConvite,
  Login,
  NovaConta,
  Senha,
  TrocarSenha,
} from '@saude/contracts';
import { z } from 'zod';
import { type Chamador, ChamadorAtual, Escopos, Publico } from '../../comum/auth';
import { COOKIE_SESSAO, cookieSessao, hashToken, lerCookie } from '../../comum/sessao';
import { ZodPipe } from '../../comum/zod.pipe';
import { CONFIG, type Config } from '../../config/config';
import { ContasService } from './contas.service';

const Esqueci = z.object({ email: z.string().trim().toLowerCase().email().max(200) });
const DefinirSenha = z.object({ token: z.string().min(20).max(200), senha: Senha });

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

  @Post('esqueci')
  @HttpCode(200)
  @Publico()
  esqueci(@Body(new ZodPipe(Esqueci)) b: z.infer<typeof Esqueci>, @Req() req: Pedido) {
    return this.service.esqueci(b.email, req.ip ?? null);
  }

  @Get('link/:token')
  @Publico()
  link(@Param('token') token: string) {
    return this.service.lerLink(token);
  }

  @Post('definir-senha')
  @HttpCode(200)
  @Publico()
  async definirSenha(
    @Body(new ZodPipe(DefinirSenha)) b: z.infer<typeof DefinirSenha>,
    @Req() req: Pedido,
    @Res({ passthrough: true }) res: Resposta,
  ) {
    const r = await this.service.definirSenha(
      b.token,
      b.senha,
      req.ip ?? null,
      req.headers['user-agent'] ?? null,
    );
    res.header('set-cookie', cookieSessao(r.token, r.maxAge, this.config.COOKIE_SEGURO));
    return r.conta;
  }

  /** A tela de login pergunta se mostra "Esqueci minha senha". */
  @Get('config')
  @Publico()
  configLogin() {
    return { email: this.service.emailConfigurado() };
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
  redefinirSenha(@Param('id') id: string, @ChamadorAtual() c: Chamador) {
    return this.service.redefinirSenha(id, c);
  }

  @Post(':id/convite')
  @HttpCode(200)
  @Escopos('contas:admin')
  reenviarConvite(
    @Param('id') id: string,
    @Body(new ZodPipe(EnviarConvite)) b: EnviarConvite,
    @ChamadorAtual() c: Chamador,
  ) {
    return this.service.reenviarConvite(id, c, b.mensagem);
  }

  @Post(':id/encerrar-sessoes')
  @HttpCode(200)
  @Escopos('contas:admin')
  encerrarSessoes(@Param('id') id: string, @ChamadorAtual() c: Chamador) {
    return this.service.encerrarSessoes(id, c);
  }
}
