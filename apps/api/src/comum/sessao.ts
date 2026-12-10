import { createHash, randomBytes } from 'node:crypto';

export const COOKIE_SESSAO = 'saude_sessao';

/**
 * O que cada papel pode fazer. 'usuario' só vê os dados da saúde; 'admin' altera dados e gerencia contas.
 * suporte:write é de todo o time: no modo Suporte cada analista cria e move as próprias demandas.
 */
export const ESCOPOS_DO_PAPEL: Record<'usuario' | 'admin', string[]> = {
  usuario: ['painel:read', 'saude:read', 'suporte:write'],
  admin: ['painel:read', 'saude:read', 'painel:write', 'cadastro:write', 'contas:admin', 'suporte:write'],
};

export const novoToken = () => randomBytes(32).toString('base64url');
export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export function lerCookie(cabecalho: string | undefined, nome: string): string | null {
  if (!cabecalho) return null;
  for (const parte of cabecalho.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    if (parte.slice(0, i).trim() === nome) return decodeURIComponent(parte.slice(i + 1).trim());
  }
  return null;
}

export function cookieSessao(token: string, maxAgeSeg: number, seguro: boolean): string {
  return [
    `${COOKIE_SESSAO}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeg}`,
    seguro ? 'Secure' : '',
  ]
    .filter(Boolean)
    .join('; ');
}
