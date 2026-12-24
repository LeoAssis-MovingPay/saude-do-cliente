import type { AndamentoRotina, IdRotina } from '@saude/contracts';
import type { Banco } from '../conexao';

export const listar = (db: Banco) => db.selectFrom('rotinas').selectAll().orderBy('id', 'desc').execute();
export type Rotina = Awaited<ReturnType<typeof listar>>[number];

/** Pedido que ainda não começou. */
export const naFila = (r: Rotina) => !!r.pedido_em && (!r.inicio_em || r.pedido_em > r.inicio_em);

export async function pedir(db: Banco, ids: IdRotina[], completo: boolean, por: string) {
  await db
    .updateTable('rotinas')
    .set({ pedido_em: new Date(), pedido_por: por, completo })
    .where('id', 'in', ids)
    .execute();
}

export async function andamento(db: Banco, a: AndamentoRotina) {
  const agora = new Date();
  const fim = a.situacao !== 'rodando';
  const atual = await db.selectFrom('rotinas').selectAll().where('id', '=', a.id).executeTakeFirst();
  const emAndamento = !!atual?.inicio_em && (!atual.fim_em || atual.fim_em < atual.inicio_em);
  // só o primeiro aviso marca o início: um pedido feito no meio da rodada continua na fila
  const comecou = !fim && (!emAndamento || a.progresso === 0);
  await db
    .updateTable('rotinas')
    .set({
      atualizado_em: agora,
      progresso: a.progresso,
      mensagem: a.mensagem,
      ...(comecou ? { inicio_em: agora, ok: null } : {}),
      ...(fim ? { fim_em: agora, ok: a.situacao === 'ok', completo: false } : {}),
      ...(a.situacao === 'ok' ? { ok_em: agora } : {}),
    })
    .where('id', '=', a.id)
    .execute();
}
