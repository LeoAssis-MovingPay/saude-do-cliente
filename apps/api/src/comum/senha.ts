import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** scrypt com sal aleatório. Formato: scrypt$N$r$p$sal$hash (base64). */
const N = 16384;
const R = 8;
const P = 1;
const TAM = 64;

function derivar(senha: string, sal: Buffer, n = N, r = R, p = P): Promise<Buffer> {
  return new Promise((ok, falha) =>
    scrypt(senha.normalize('NFKC'), sal, TAM, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) =>
      e ? falha(e) : ok(k),
    ),
  );
}

export async function hashSenha(senha: string): Promise<string> {
  const sal = randomBytes(16);
  const k = await derivar(senha, sal);
  return `scrypt$${N}$${R}$${P}$${sal.toString('base64')}$${k.toString('base64')}`;
}

export async function conferirSenha(senha: string, guardado: string): Promise<boolean> {
  const [alg, n, r, p, sal, hash] = guardado.split('$');
  if (alg !== 'scrypt' || !sal || !hash) return false;
  const esperado = Buffer.from(hash, 'base64');
  const k = await derivar(senha, Buffer.from(sal, 'base64'), Number(n), Number(r), Number(p));
  return k.length === esperado.length && timingSafeEqual(k, esperado);
}

/** Senha provisória legível (sem 0/O/1/l), 12 caracteres. */
export function senhaProvisoria(): string {
  const alfabeto = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = randomBytes(12);
  return Array.from(b, (x) => alfabeto[x % alfabeto.length]).join('');
}

/** Hash fixo para gastar o mesmo tempo quando o e-mail não existe (não revela quem tem conta). */
export const HASH_FALSO =
  'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';
