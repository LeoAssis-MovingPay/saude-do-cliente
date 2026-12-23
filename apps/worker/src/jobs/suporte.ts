import { type Banco, suporte } from '@saude/db';
import { type ClienteJira, type StatusDsmmLido, registrarStatusDsmm } from '@saude/ingestao';

/** Lê no Jira só as DSMMs ligadas a demanda aberta e avisa quem espera. Uma chave com erro não para as outras. */
export async function processarDsmm(db: Banco, jira: ClienteJira) {
  const chaves = await suporte.dsmmsAcompanhadas(db);
  const lidos: StatusDsmmLido[] = [];
  let erros = 0;
  let ultimo = '';
  for (const chave of chaves) {
    try {
      const s = await jira.status(chave);
      if (s) lidos.push(s);
    } catch (e) {
      erros++;
      ultimo = (e as Error).message;
    }
  }
  const r = await registrarStatusDsmm(db, lidos);
  if (erros && erros === chaves.length) throw new Error(`Jira: nenhuma DSMM lida (${ultimo})`);
  return { lidas: lidos.length, erros, ...r };
}
