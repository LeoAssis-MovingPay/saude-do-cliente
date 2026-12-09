import type { Sugestao } from '@saude/contracts';
import { type Banco, sugestoes, vinculos } from '@saude/db';

/**
 * Grava as sugestões do Grok (atrito, vínculo, motivo, elogio) como pendentes. A empresa de um atrito ou elogio vem do
 * empresa_id informado ou do primeiro telefone conhecido; a de um vínculo, do grupo.
 */
export async function registrarSugestoes(
  db: Banco,
  itens: Sugestao[],
  mapaTel?: Map<string, { empresa_id: string }>,
) {
  if (itens.length === 0) return 0;
  const tels = itens.flatMap((s) => (s.tipo === 'atrito' || s.tipo === 'elogio' ? s.telefones : []));
  const mapa = mapaTel?.size ? mapaTel : await vinculos.resolverTelefones(db, tels);
  const jids = itens.flatMap((s) => (s.tipo === 'vinculo' && s.grupo_jid ? [s.grupo_jid] : []));
  const grupos = await vinculos.resolverGrupos(db, jids);

  return sugestoes.inserirSugestoes(
    db,
    itens.map((s) => {
      let empresa: string | null = null;
      if (s.tipo === 'atrito' || s.tipo === 'elogio')
        empresa = s.empresa_id ?? s.telefones.map((t) => mapa.get(t)?.empresa_id).find(Boolean) ?? null;
      if (s.tipo === 'vinculo' && s.grupo_jid) empresa = grupos.get(s.grupo_jid) ?? null;
      return {
        chave: s.chave,
        tipo: s.tipo,
        empresa_id: empresa,
        confianca: s.confianca ?? null,
        payload: s,
      };
    }),
  );
}
