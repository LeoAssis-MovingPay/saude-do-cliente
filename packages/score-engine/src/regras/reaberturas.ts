import type { RegraSaude } from '../tipos';

/** Tickets reabertos nos últimos 30 dias. */
export const regraReaberturas: RegraSaude = {
  id: 'reaberturas',
  fonte: 'Jira',
  maximo: (c) => c.reaberturas.maximo,
  avaliar(s, c) {
    const n = s.reaberturas30d;
    if (n === 0) return null;
    return {
      pontos: n * c.reaberturas.porReabertura,
      texto: `${n} ${n === 1 ? 'ticket reaberto' : 'tickets reabertos'} em 30 dias`,
    };
  },
};
