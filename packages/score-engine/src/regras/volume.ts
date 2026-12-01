import type { RegraSaude } from '../tipos';

/** Volume de interações acima do normal do próprio cliente. */
export const regraVolume: RegraSaude = {
  id: 'volume',
  fonte: 'WhatsApp + Jira',
  maximo: (c) => c.volume.maximo,
  avaliar(s, c) {
    const { atual, mediaBase } = s.volume;
    if (!mediaBase || mediaBase <= 0) return null; // sem histórico, sem comparação
    const razao = atual / mediaBase;
    if (razao < c.volume.inicio) return null;
    const passos = (razao - c.volume.inicio) / c.volume.passo;
    const fmt = razao.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    return { pontos: passos * c.volume.pontosPorPasso, texto: `Interações ${fmt}× acima da média própria` };
  },
};
