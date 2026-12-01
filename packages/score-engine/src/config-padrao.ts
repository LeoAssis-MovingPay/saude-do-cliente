import type { ConfigScore } from './tipos';

/**
 * Pesos iniciais (v1). Revisar depois de 2–3 meses comparando com clientes que de fato reclamaram ou saíram.
 * Ao mudar qualquer valor, suba a `versao`: cada snapshot guarda a versão usada.
 */
export const CONFIG_PADRAO: ConfigScore = {
  versao: '2026-12-01.v1',
  faixas: { atencao: 50, saudavel: 75 },
  ticketsAbertos: { porCritico: 7.5, porAlto: 3, maximo: 20 },
  volume: { inicio: 1.2, passo: 0.5, pontosPorPasso: 5, maximo: 15 },
  atritos: {
    pesos: { alta: 12, media: 6, baixa: 3 },
    diasAteZerar: { alta: 120, media: 60, baixa: 30 },
    maximo: 25,
  },
  dsmm: { porDsmm: 8, maximo: 16 },
  primeiraResposta: { minutosPorPonto: 5, maximo: 10 },
  reaberturas: { porReabertura: 3, maximo: 9 },
  ajusteManual: { maximo: 5 },
};
