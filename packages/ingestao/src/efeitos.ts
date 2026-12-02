import type { ParMetrica } from '@saude/db';

/**
 * O que uma ingestão deixa para depois: pares (empresa, usuário|_sem_vinculo, dia) cujas métricas
 * mudaram e entidades cuja saúde precisa ser recalculada. Quem chama (API ou worker) enfileira.
 * Mudança de vínculo sempre traz o par antigo e o novo: o antigo é zerado no recálculo.
 */
export interface Efeitos {
  pares: ParMetrica[];
  saude: { usuarios: string[]; empresas: string[] };
}

export interface ResultadoIngestao<R> extends Efeitos {
  resumo: R;
}

export function efeitosVazios(): Efeitos {
  return { pares: [], saude: { usuarios: [], empresas: [] } };
}

/** Junta efeitos sem repetir pares nem entidades. */
export function juntarEfeitos(...lista: Efeitos[]): Efeitos {
  const pares = new Map<string, ParMetrica>();
  const usuarios = new Set<string>();
  const empresas = new Set<string>();
  for (const e of lista) {
    for (const p of e.pares) pares.set(`${p.empresa_id}|${p.usuario_id}|${p.dia}`, p);
    for (const u of e.saude.usuarios) usuarios.add(u);
    for (const x of e.saude.empresas) empresas.add(x);
  }
  return { pares: [...pares.values()], saude: { usuarios: [...usuarios], empresas: [...empresas] } };
}
