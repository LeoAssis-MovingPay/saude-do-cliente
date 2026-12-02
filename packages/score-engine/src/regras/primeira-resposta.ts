import type { RegraSaude } from '../tipos';
import { formatarDuracao } from '../util/tempo';

/** Tempo médio de 1ª resposta acima da média geral. */
export const regraPrimeiraResposta: RegraSaude = {
  id: 'primeira_resposta',
  fonte: 'WhatsApp',
  maximo: (c) => c.primeiraResposta.maximo,
  avaliar(s, c) {
    const { mediaSeg, mediaGeralSeg } = s.primeiraResposta;
    if (mediaSeg == null || mediaGeralSeg == null) return null;
    const excessoSeg = mediaSeg - mediaGeralSeg;
    if (excessoSeg <= 0) return null;
    const pontos = excessoSeg / 60 / c.primeiraResposta.minutosPorPonto;
    return { pontos, texto: `1ª resposta no WhatsApp ${formatarDuracao(excessoSeg)} acima da média geral` };
  },
};
