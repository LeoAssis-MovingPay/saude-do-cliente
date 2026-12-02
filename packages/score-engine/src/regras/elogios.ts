import type { RegraSaude } from '../tipos';
import { diasEntre } from '../util/tempo';

/** Elogio do cliente: devolve pontos por um tempo. Feedback sem elogio não entra aqui. */
export const regraElogios: RegraSaude = {
  id: 'elogios',
  fonte: 'Manual',
  maximo: (c) => c.elogios.maximo,
  avaliar(s, c) {
    const validos = s.elogios.filter((e) => diasEntre(e.ocorridoEm, s.referencia) <= c.elogios.dias);
    if (validos.length === 0) return null;
    return {
      // negativo = devolve pontos
      pontos: -validos.length * c.elogios.porElogio,
      texto: validos.length === 1 ? 'Elogio do cliente' : `${validos.length} elogios do cliente`,
    };
  },
};
