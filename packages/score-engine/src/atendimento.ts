export interface MensagemAtendimento {
  msgId: string;
  telefone: string;
  lado: 'cliente' | 'suporte';
  enviadaEm: Date;
}

export interface TemposAtendimento {
  inicioEm: Date | null;
  /** Telefone do cliente que abriu o atendimento: é para ele que o tempo de espera conta. */
  telefoneQueEsperou: string | null;
  primeiraRespostaEm: Date | null;
  primeiraRespostaSeg: number | null;
  mensagensCliente: number;
}

/**
 * Calcula a 1ª resposta de um atendimento: da primeira mensagem do cliente até a primeira
 * mensagem do suporte depois dela. Funciona igual em conversa direta e em grupo.
 * Recebe todas as mensagens conhecidas do atendimento (pode ser chamada de novo quando chegam mais).
 */
export function calcularTemposAtendimento(mensagens: readonly MensagemAtendimento[]): TemposAtendimento {
  const ordenadas = [...mensagens].sort((a, b) => a.enviadaEm.getTime() - b.enviadaEm.getTime());
  const primeiraCliente = ordenadas.find((m) => m.lado === 'cliente') ?? null;
  const mensagensCliente = ordenadas.filter((m) => m.lado === 'cliente').length;
  if (!primeiraCliente) {
    return {
      inicioEm: null,
      telefoneQueEsperou: null,
      primeiraRespostaEm: null,
      primeiraRespostaSeg: null,
      mensagensCliente,
    };
  }
  const resposta = ordenadas.find(
    (m) => m.lado === 'suporte' && m.enviadaEm.getTime() >= primeiraCliente.enviadaEm.getTime(),
  );
  return {
    inicioEm: primeiraCliente.enviadaEm,
    telefoneQueEsperou: primeiraCliente.telefone,
    primeiraRespostaEm: resposta?.enviadaEm ?? null,
    primeiraRespostaSeg: resposta
      ? Math.round((resposta.enviadaEm.getTime() - primeiraCliente.enviadaEm.getTime()) / 1000)
      : null,
    mensagensCliente,
  };
}
