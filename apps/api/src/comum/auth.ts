import { createHash, timingSafeEqual } from 'node:crypto';
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Escopo } from '@saude/contracts';
import { type Banco, contas } from '@saude/db';
import { CONFIG, type Config } from '../config/config';
import { BANCO } from '../infra/infra.module';
import { COOKIE_SESSAO, ESCOPOS_DO_PAPEL, hashToken, lerCookie } from './sessao';

const CHAVE_ESCOPOS = 'escopos';
const CHAVE_PUBLICO = 'publico';

/** Escopos exigidos pela rota (todos). */
export const Escopos = (...escopos: Escopo[]) => SetMetadata(CHAVE_ESCOPOS, escopos);
/** Rota sem autenticação (ex.: health check). */
export const Publico = () => SetMetadata(CHAVE_PUBLICO, true);

export interface Chamador {
  nome: string;
  escopos: string[];
  /** Login do painel: a conta e o hash da sessão. Token de serviço: ausentes. */
  conta?: { id: string; email: string; papel: 'usuario' | 'admin'; trocar_senha: boolean };
  sessao?: string;
}

/** Quem chamou a rota: a pessoa logada no painel ou o token de serviço (Grok). */
export const ChamadorAtual = createParamDecorator((_: unknown, ctx: ExecutionContext): Chamador => {
  return ctx.switchToHttp().getRequest().chamador;
});

function sha256(texto: string): Buffer {
  return createHash('sha256').update(texto).digest();
}

/**
 * Duas formas de entrar:
 * - token Bearer de serviço (o Grok, scripts): hash SHA-256 em API_TOKENS, escopos fixos do token;
 * - login do painel: cookie de sessão httpOnly; os escopos vêm do papel da conta (usuario só lê, admin altera).
 */
@Injectable()
export class GuardaTokens implements CanActivate {
  private readonly tokens: { nome: string; hash: Buffer; escopos: string[] }[];

  constructor(
    private readonly reflector: Reflector,
    @Inject(CONFIG) config: Config,
    @Inject(BANCO) private readonly db: Banco,
  ) {
    this.tokens = config.API_TOKENS.map((t) => ({
      nome: t.nome,
      hash: Buffer.from(t.sha256, 'hex'),
      escopos: t.escopos,
    }));
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const alvo = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(CHAVE_PUBLICO, alvo)) return true;

    const req = ctx.switchToHttp().getRequest();
    const chamador = await this.identificar(req);
    if (!chamador) throw new UnauthorizedException({ erro: 'nao_autenticado' });

    // senha provisória: até trocar, só as rotas da própria conta
    if (chamador.conta?.trocar_senha && !String(req.url ?? '').includes('/auth/'))
      throw new ForbiddenException({
        erro: 'trocar_senha',
        mensagem: 'Troque a senha provisória para continuar.',
      });

    const exigidos = this.reflector.getAllAndOverride<string[]>(CHAVE_ESCOPOS, alvo) ?? [];
    const faltando = exigidos.filter((e) => !chamador.escopos.includes(e));
    if (faltando.length) throw new ForbiddenException({ erro: 'sem_permissao', faltando });

    req.chamador = chamador;
    return true;
  }

  private async identificar(req: { headers: Record<string, string | undefined> }): Promise<Chamador | null> {
    const cab = req.headers.authorization;
    const token = cab?.startsWith('Bearer ') ? cab.slice(7).trim() : null;
    if (token) {
      const hash = sha256(token);
      const dono = this.tokens.find((t) => t.hash.length === hash.length && timingSafeEqual(t.hash, hash));
      if (!dono) throw new UnauthorizedException({ erro: 'token_invalido' });
      return { nome: dono.nome, escopos: dono.escopos };
    }
    const cookie = lerCookie(req.headers.cookie, COOKIE_SESSAO);
    if (!cookie) return null;
    const sessao = hashToken(cookie);
    const c = await contas.contaDaSessao(this.db, sessao);
    if (!c) return null;
    return {
      nome: c.nome,
      escopos: ESCOPOS_DO_PAPEL[c.papel],
      conta: { id: c.id, email: c.email, papel: c.papel, trocar_senha: c.trocar_senha },
      sessao,
    };
  }
}
