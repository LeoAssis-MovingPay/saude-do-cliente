const partes = (nome: string) =>
  nome
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/**
 * O nome do WhatsApp quase nunca é igual ao do cadastro ("Thalita - Mais todos" × "Thalita Souza").
 * Vale quando um contém o outro com pelo menos duas palavras, ou quando o primeiro nome é o mesmo e ninguém mais na
 * empresa tem esse primeiro nome (`outros` = os demais nomes da empresa).
 */
export function mesmaPessoa(a: string | null, b: string, outros: string[] = []): boolean {
  const x = partes(a ?? '');
  const y = partes(b);
  if (!x.length || !y.length) return false;
  if (x.join(' ') === y.join(' ')) return true;
  const [menor, maior] = x.length <= y.length ? [x, y] : [y, x];
  if (menor.length >= 2 && menor.every((p) => maior.includes(p))) return true;
  const primeiro = y[0] as string;
  if (primeiro.length < 3 || x[0] !== primeiro) return false;
  return !outros.some((o) => partes(o)[0] === primeiro);
}
