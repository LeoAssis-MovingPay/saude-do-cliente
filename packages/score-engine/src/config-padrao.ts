import type { ConfigScore } from './tipos';

/**
 * Pesos iniciais (v1). Revisar depois de 2–3 meses comparando com clientes que de fato reclamaram ou saíram.
 * Ao mudar qualquer valor, suba a `versao`: cada snapshot guarda a versão usada.
 */
export const CONFIG_PADRAO: ConfigScore = {
  versao: '2026-12-03.v3',
  faixas: { atencao: 50, saudavel: 75 },
  ticketsAbertos: { porCritico: 7.5, porAlto: 3, maximo: 20 },
  volume: { inicio: 1.2, passo: 0.5, pontosPorPasso: 5, maximo: 15 },
  atritos: {
    pesos: { altissima: 20, alta: 12, media: 6, baixa: 3 },
    diasAteZerar: { altissima: 180, alta: 120, media: 60, baixa: 30 },
    maximo: 30,
  },
  dsmm: {
    pesos: { critica: 8, alta: 5, media: 3, baixa: 2 },
    carenciaDias: { critica: 0, alta: 15, media: 30, baixa: 30 },
    maximo: 16,
  },
  supParado: { diasLimite: 3, porTicket: 2, maximo: 8 },
  primeiraRespostaJira: { horasPorPonto: 2, minimoTickets: 2, maximo: 6 },
  entregas: { porEntrega: 3, dias: 90, maximo: 6 },
  elogios: { porElogio: 3, dias: 60, maximo: 6 },
  primeiraResposta: { minutosPorPonto: 5, maximo: 10 },
  reaberturas: { porReabertura: 3, maximo: 9 },
  ajusteManual: { maximo: 5 },
};
