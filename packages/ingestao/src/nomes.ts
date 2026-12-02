import { normalizarNome } from '@saude/contracts';

/** Acha a empresa cujo nome aparece dentro do texto (ex.: nome do grupo "Alfa Pay | Suporte"). O nome mais longo vence. */
export function empresaPorNomeContido(
  texto: string,
  empresas: { id: string; nome: string }[],
): string | null {
  const alvo = ` ${normalizarNome(texto)} `;
  let melhor: { id: string; tam: number } | null = null;
  for (const e of empresas) {
    const n = normalizarNome(e.nome);
    if (n.length < 4) continue;
    if (alvo.includes(` ${n} `) && (!melhor || n.length > melhor.tam)) melhor = { id: e.id, tam: n.length };
  }
  return melhor?.id ?? null;
}
