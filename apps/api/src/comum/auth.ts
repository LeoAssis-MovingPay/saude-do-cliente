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
import { CONFIG, type Config } from '../config/config';

const CHAVE_ESCOPOS = 'escopos';
const CHAVE_PUBLICO = 'publico';

/** Escopos exigidos pela rota (todos). */
export const Escopos = (...escopos: Escopo[]) => SetMetadata(CHAVE_ESCOPOS, escopos);
/** Rota sem autenticação (ex.: health check). */
export const Publico = () => SetMetadata(CHAVE_PUBLICO, true);

export interface Chamador {
  nome: string;
  escopos: string[];
}

/** Quem chamou a rota (o token de serviço ou, no futuro, o usuário do SSO). */
export const ChamadorAtual = createParamDecorator((_: unknown, ctx: ExecutionContext): Chamador => {
  return ctx.switchToHttp().getRequest().chamador;
});

function sha256(texto: string): Buffer {
  return createHash('sha256').update(texto).digest();
}

/**
 * Autenticação por token Bearer de serviço (o Grok e o painel).
 * Os tokens ficam só como hash SHA-256 na configuração.
 * Para o login do time, troque/adicione um guard de SSO (ex.: Keycloak) que preencha `request.chamador`.
 */
@Injectable()
export class GuardaTokens implements CanActivate {
  private readonly tokens: { nome: string; hash: Buffer; escopos: string[] }[];

  constructor(
    private readonly reflector: Reflector,
    @Inject(CONFIG) config: Config,
  ) {
    this.tokens = config.API_TOKENS.map((t) => ({
      nome: t.nome,
      hash: Buffer.from(t.sha256, 'hex'),
      escopos: t.escopos,
    }));
  }

  canActivate(ctx: ExecutionContext): boolean {
    const alvo = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(CHAVE_PUBLICO, alvo)) return true;

    const req = ctx.switchToHttp().getRequest();
    const cab: string | undefined = req.headers.authorization;
    const token = cab?.startsWith('Bearer ') ? cab.slice(7).trim() : null;
    if (!token) throw new UnauthorizedException({ erro: 'token_ausente' });

    const hash = sha256(token);
    const dono = this.tokens.find((t) => t.hash.length === hash.length && timingSafeEqual(t.hash, hash));
    if (!dono) throw new UnauthorizedException({ erro: 'token_invalido' });

    const exigidos = this.reflector.getAllAndOverride<string[]>(CHAVE_ESCOPOS, alvo) ?? [];
    const faltando = exigidos.filter((e) => !dono.escopos.includes(e));
    if (faltando.length) throw new ForbiddenException({ erro: 'escopo_insuficiente', faltando });

    req.chamador = { nome: dono.nome, escopos: dono.escopos } satisfies Chamador;
    return true;
  }
}
