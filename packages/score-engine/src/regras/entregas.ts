import type { RegraSaude } from '../tipos';
import { diasEntre } from '../util/tempo';

/** Pedido do cliente entregue (Melhoria, Feature, Nova função): devolve pontos por um tempo. */
export const regraEntregas: RegraSaude = {
  id: 'entregas',
  fonte: 'Jira',
  maximo: (c) => c.entregas.maximo,
  avaliar(s, c) {
    const validas = s.entregas.filter((e) => diasEntre(e.resolvidoEm, s.referencia) <= c.entregas.dias);
    if (validas.length === 0) return null;
    const chaves = validas
      .slice(0, 3)
      .map((e) => e.chave)
      .join(', ');
    return {
      // negativo = devolve pontos
      pontos: -validas.length * c.entregas.porEntrega,
      texto: `${validas.length === 1 ? 'Pedido entregue' : `${validas.length} pedidos entregues`}: ${chaves}${validas.length > 3 ? '…' : ''}`,
    };
  },
};
