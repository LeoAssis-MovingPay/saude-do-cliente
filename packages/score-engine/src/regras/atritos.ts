import type { RegraSaude } from '../tipos';
import { diasEntre, formatarDiaMes } from '../util/tempo';

const NOME = { baixa: 'baixa', media: 'média', alta: 'alta', altissima: 'altíssima' } as const;

/** Atritos ativos, perdendo peso linearmente até zerar. Resolvidos não contam. */
export const regraAtritos: RegraSaude = {
  id: 'atritos',
  fonte: 'Manual',
  maximo: (c) => c.atritos.maximo,
  avaliar(s, c) {
    let total = 0;
    const descritos: string[] = [];
    for (const a of s.atritos) {
      if (a.resolvido) continue;
      const dias = Math.max(0, diasEntre(a.ocorridoEm, s.referencia));
      const fracao = Math.max(0, 1 - dias / c.atritos.diasAteZerar[a.gravidade]);
      if (fracao === 0) continue;
      total += c.atritos.pesos[a.gravidade] * fracao;
      descritos.push(`${a.titulo} (${NOME[a.gravidade]}, ${formatarDiaMes(a.ocorridoEm)})`);
    }
    if (total === 0) return null;
    const rotulo = descritos.length === 1 ? 'Atrito ativo' : `${descritos.length} atritos ativos`;
    return { pontos: total, texto: `${rotulo}: ${descritos.join('; ')}` };
  },
};
