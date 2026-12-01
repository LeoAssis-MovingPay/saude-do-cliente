import type { RegraSaude } from '../tipos';

/** Percepção do responsável pela conta, de -5 (piora) a +5 (melhora). */
export const regraAjusteManual: RegraSaude = {
  id: 'ajuste_manual',
  fonte: 'Manual',
  maximo: (c) => c.ajusteManual.maximo,
  avaliar(s, c) {
    const a = s.ajusteManual;
    if (!a || a.valor === 0) return null;
    const valor = Math.max(-c.ajusteManual.maximo, Math.min(c.ajusteManual.maximo, a.valor));
    // valor negativo piora o score => pontos positivos (penalidade)
    return { pontos: -valor, texto: `Ajuste do responsável: ${a.nota}` };
  },
};
