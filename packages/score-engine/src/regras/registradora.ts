import type { RegraSaude } from '../tipos';

/** Caso crítico na registradora: o cliente vende, mas as URs não chegam lá. */
export const regraRegistradora: RegraSaude = {
  id: 'registradora',
  fonte: 'Registradora',
  maximo: (c) => c.registradora.descontoSaude,
  avaliar(s, c) {
    if (!s.registradoraCritica) return null;
    return { pontos: c.registradora.descontoSaude, texto: s.registradoraCritica.motivo };
  },
};
