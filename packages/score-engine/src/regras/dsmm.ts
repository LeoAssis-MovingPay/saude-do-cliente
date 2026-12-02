import type { RegraSaude } from '../tipos';

const NOME = { critica: 'Altíssima', alta: 'Alta', media: 'Média', baixa: 'Baixa' } as const;

/**
 * Bugs DSMM abertos que afetam o cliente. Desenvolvimento pode demorar: cada prioridade tem carência
 * antes de pesar (Altíssima pesa desde o 1º dia). DSMMs ligados entre si são a mesma falha: o grupo
 * conta uma vez, pela maior prioridade já vencida.
 */
export const regraDsmm: RegraSaude = {
  id: 'dsmm',
  fonte: 'Jira',
  maximo: (c) => c.dsmm.maximo,
  avaliar(s, c) {
    const porGrupo = new Map<
      string,
      { chave: string; peso: number; prioridade: keyof typeof NOME; dias: number }
    >();
    for (const b of s.dsmmBugs) {
      if (b.diasAberto < c.dsmm.carenciaDias[b.prioridade]) continue;
      const peso = c.dsmm.pesos[b.prioridade];
      const atual = porGrupo.get(b.grupo);
      if (!atual || peso > atual.peso)
        porGrupo.set(b.grupo, { chave: b.chave, peso, prioridade: b.prioridade, dias: b.diasAberto });
    }
    if (porGrupo.size === 0) return null;
    const itens = [...porGrupo.values()].sort((a, b) => b.peso - a.peso);
    const pontos = itens.reduce((t, i) => t + i.peso, 0);
    const lista = itens
      .slice(0, 3)
      .map((i) => `${i.chave} (${NOME[i.prioridade]}, ${i.dias}d)`)
      .join(', ');
    return {
      pontos,
      texto: `${itens.length === 1 ? 'Bug em desenvolvimento aberto' : `${itens.length} bugs em desenvolvimento abertos`}: ${lista}${itens.length > 3 ? '…' : ''}`,
    };
  },
};
