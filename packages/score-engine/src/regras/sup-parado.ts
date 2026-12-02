import type { RegraSaude } from '../tipos';

/** SUP é o primeiro atendimento e tem que ser rápido: em andamento há mais de N dias tira pontos. */
export const regraSupParado: RegraSaude = {
  id: 'sup_parado',
  fonte: 'Jira',
  maximo: (c) => c.supParado.maximo,
  avaliar(s, c) {
    const parados = s.supParados.filter((t) => t.dias > c.supParado.diasLimite);
    if (parados.length === 0) return null;
    const mais = parados.reduce((m, t) => Math.max(m, t.dias), 0);
    return {
      pontos: parados.length * c.supParado.porTicket,
      texto: `${parados.length} ${parados.length === 1 ? 'SUP parado' : 'SUPs parados'} há mais de ${c.supParado.diasLimite} dias (o mais antigo: ${mais} dias)`,
    };
  },
};
