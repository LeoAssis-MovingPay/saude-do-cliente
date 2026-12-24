import { rotinas } from '@saude/db';

const MIN = 60_000;
/** O cron do servidor busca pedidos a cada 5 min; três vezes sem buscar já é problema. */
const ESPERA_MAX_MIN = 16;
const PARADA_MIN = 30;

export type EstadoRotina = 'nunca' | 'na_fila' | 'rodando' | 'parada' | 'ok' | 'erro';

/** Em que pé está a atualização, com a frase que a tela mostra. */
export function estadoDaRotina(
  r: rotinas.Rotina,
  agora: Date,
): { estado: EstadoRotina; progresso: number | null; mensagem: string | null } {
  const ha = (d: Date | null) => (d ? (agora.getTime() - d.getTime()) / MIN : Number.POSITIVE_INFINITY);
  const aberta = !!r.inicio_em && (!r.fim_em || r.fim_em < r.inicio_em);
  if (aberta && ha(r.atualizado_em) <= PARADA_MIN)
    return { estado: 'rodando', progresso: r.progresso, mensagem: r.mensagem };
  if (rotinas.naFila(r))
    return {
      estado: 'na_fila',
      progresso: null,
      mensagem:
        ha(r.pedido_em) > ESPERA_MAX_MIN
          ? 'O servidor ainda não buscou o pedido. Confira se a rotina está agendada (run-uso.sh --pedidos) ou se outra rodada está em andamento.'
          : 'Pedido feito: começa em até 5 minutos.',
    };
  if (aberta)
    return {
      estado: 'parada',
      progresso: null,
      mensagem: 'A última rodada parou no meio. Peça de novo: ela continua de onde estava.',
    };
  if (!r.fim_em) return { estado: 'nunca', progresso: null, mensagem: null };
  return { estado: r.ok ? 'ok' : 'erro', progresso: null, mensagem: r.mensagem };
}
