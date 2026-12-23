import { type Banco, logs, suporte } from '@saude/db';
import { type ClienteJira, type StatusDsmmLido, registrarStatusDsmm } from '@saude/ingestao';

const ORIGEM = 'suporte.dsmm';

/**
 * Lê no Jira só as DSMMs ligadas a demanda aberta e avisa quem espera. Uma chave com erro não para as outras.
 * No log do Suporte entra só o que importa: mudança de status, e a falha quando começa ou muda (não a cada 5 min).
 */
export async function processarDsmm(db: Banco, jira: ClienteJira) {
  const chaves = await suporte.dsmmsAcompanhadas(db);
  const lidos: StatusDsmmLido[] = [];
  const falhas: { chave: string; erro: string }[] = [];
  let semResposta = 0;
  for (const chave of chaves) {
    try {
      const s = await jira.status(chave);
      if (s) lidos.push(s);
      else falhas.push({ chave, erro: 'não encontrada, ou o token não tem acesso a ela' });
    } catch (e) {
      semResposta++;
      falhas.push({ chave, erro: (e as Error).message });
    }
  }
  const r = await registrarStatusDsmm(db, lidos);
  const erro = falhas.length
    ? `${falhas.length} de ${chaves.length} DSMMs sem leitura (${falhas[0]?.chave}: ${falhas[0]?.erro})`
    : null;
  const antes = await suporte.marcarLeituraDsmm(db, erro, !chaves.length || semResposta < chaves.length);
  const linhas: Parameters<typeof logs.gravar>[1] = [];
  if (r.mudaram)
    linhas.push({
      nivel: 'info',
      origem: ORIGEM,
      mensagem: `Status de DSMM mudou em ${r.mudaram} demanda(s); ${r.avisos} aviso(s) para o time`,
      detalhes: { lidos },
    });
  if (erro && erro !== antes)
    linhas.push({ nivel: 'erro', origem: ORIGEM, mensagem: erro, detalhes: { falhas } });
  if (!erro && antes)
    linhas.push({ nivel: 'info', origem: ORIGEM, mensagem: 'Leitura das DSMMs normalizada' });
  await logs.gravar(
    db,
    linhas.map((l) => ({ ...l, enviado_por: 'painel' })),
  );
  return { lidas: lidos.length, erros: falhas.length, ...r };
}
