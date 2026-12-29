import type { ConfigScore } from './tipos';

/**
 * Pesos iniciais (v1). Revisar depois de 2–3 meses comparando com clientes que de fato reclamaram ou saíram.
 * Ao mudar qualquer valor, suba a `versao`: cada snapshot guarda a versão usada.
 */
export const CONFIG_PADRAO: ConfigScore = {
  versao: '2026-12-29.v5',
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
  quedaUso: { inicioPct: 20, pontos: 5, pctPorPonto: 3, maximo: 15 },
  registradora: {
    carenciaDiasUteis: 2,
    coberturaMinima: 99,
    pontosPorPctCobertura: 4,
    maximoCobertura: 40,
    toleranciaParadasPct: 2,
    pontosPorPctParadas: 0.5,
    maximoParadas: 40,
    toleranciaDiasSemUr: 2,
    pontosPorDiaSemUr: 10,
    maximoDiasSemUr: 20,
    paradasCriticoPct: 80,
    notaMaximaCritico: 25,
    descontoSaude: 15,
  },
  pesoUso: {
    niveis: { A: 1.3, B: 1.15, C: 1, D: 0.9, E: 0.8 },
    sinais: {
      tickets_abertos: true,
      sup_parado: true,
      dsmm: true,
      reaberturas: true,
      primeira_resposta: true,
      primeira_resposta_jira: true,
      volume: true,
      atritos: true,
      queda_uso: false,
      registradora: false,
    },
  },
};

/**
 * A config guardada no banco por cima da padrão, grupo a grupo: uma versão antiga, sem 'altissima' ou sem
 * 'elogios', herda o que falta. Sem nada no banco, vale a padrão.
 */
export function lerConfigScore(banco: unknown): ConfigScore {
  if (!banco || typeof banco !== 'object') return CONFIG_PADRAO;
  const c: Record<string, unknown> = { ...CONFIG_PADRAO };
  for (const [k, v] of Object.entries(banco)) {
    const padrao = (CONFIG_PADRAO as unknown as Record<string, unknown>)[k];
    c[k] =
      v && typeof v === 'object' && padrao && typeof padrao === 'object'
        ? mesclar(padrao as Record<string, unknown>, v as Record<string, unknown>)
        : v;
  }
  return c as unknown as ConfigScore;
}

function mesclar(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  const r: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(b))
    r[k] =
      v && typeof v === 'object' && a[k] && typeof a[k] === 'object'
        ? { ...(a[k] as object), ...(v as object) }
        : v;
  return r;
}
