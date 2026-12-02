import type { RegraSaude } from '../tipos';
import { formatarDuracao } from '../util/tempo';

/** 1ª resposta dos SUP acima da média da carteira. */
export const regraPrimeiraRespostaJira: RegraSaude = {
  id: 'primeira_resposta_jira',
  fonte: 'Jira',
  maximo: (c) => c.primeiraRespostaJira.maximo,
  avaliar(s, c) {
    const { mediaSeg, n, mediaGeralSeg } = s.primeiraRespostaJira;
    if (mediaSeg == null || mediaGeralSeg == null || n < c.primeiraRespostaJira.minimoTickets) return null;
    const excessoSeg = mediaSeg - mediaGeralSeg;
    if (excessoSeg <= 0) return null;
    return {
      pontos: excessoSeg / 3600 / c.primeiraRespostaJira.horasPorPonto,
      texto: `1ª resposta nos SUP ${formatarDuracao(excessoSeg)} acima da média geral`,
    };
  },
};
