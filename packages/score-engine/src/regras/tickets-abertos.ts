import type { RegraSaude } from '../tipos';

/** Tickets críticos e altos em aberto no Jira. */
export const regraTicketsAbertos: RegraSaude = {
  id: 'tickets_abertos',
  fonte: 'Jira',
  maximo: (c) => c.ticketsAbertos.maximo,
  avaliar(s, c) {
    const criticos = s.ticketsAbertos.filter((t) => t.prioridade === 'critica').length;
    const altos = s.ticketsAbertos.filter((t) => t.prioridade === 'alta').length;
    if (criticos + altos === 0) return null;
    const bruto = criticos * c.ticketsAbertos.porCritico + altos * c.ticketsAbertos.porAlto;
    const partes = [
      criticos ? `${criticos} ${criticos === 1 ? 'ticket crítico' : 'tickets críticos'}` : null,
      altos ? `${altos} ${altos === 1 ? 'alto' : 'altos'}` : null,
    ].filter(Boolean);
    return { pontos: bruto, texto: `${partes.join(' e ')} ${criticos + altos === 1 ? 'aberto' : 'abertos'}` };
  },
};
