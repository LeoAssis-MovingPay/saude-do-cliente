import type { RegraSaude } from '../tipos';

/** O cliente usa menos o sistema do que costumava, além do que a carteira toda variou no mês. */
export const regraQuedaUso: RegraSaude = {
  id: 'queda_uso',
  fonte: 'Console',
  maximo: (c) => c.quedaUso.maximo,
  avaliar(s, c) {
    if (!s.variacaoUso) return null;
    const queda = -(s.variacaoUso.pct - s.variacaoUso.medianaCarteira);
    if (queda < c.quedaUso.inicioPct || queda <= 0) return null;
    return {
      pontos: c.quedaUso.pontos + (queda - c.quedaUso.inicioPct) / c.quedaUso.pctPorPonto,
      texto: `Uso do sistema ${Math.round(queda)}% abaixo do normal deste cliente`,
    };
  },
};
