import type { RegraSaude } from '../tipos';

/** DSMMs (bugs) em aberto ligados a tickets do cliente. */
export const regraDsmm: RegraSaude = {
  id: 'dsmm',
  fonte: 'Jira',
  maximo: (c) => c.dsmm.maximo,
  avaliar(s, c) {
    const n = s.dsmmsAbertos.length;
    if (n === 0) return null;
    return { pontos: n * c.dsmm.porDsmm, texto: `Afetado por ${s.dsmmsAbertos.join(', ')} em aberto` };
  },
};
