export const FUSO_PADRAO = 'America/Sao_Paulo';
const MS_DIA = 86_400_000;

/** Dia civil (YYYY-MM-DD) de um instante no fuso informado. */
export function diaLocal(instante: Date, fuso = FUSO_PADRAO): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instante);
}

export function diasEntre(inicio: Date, fim: Date): number {
  return (fim.getTime() - inicio.getTime()) / MS_DIA;
}

export function formatarDuracao(segundos: number): string {
  const min = Math.round(segundos / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

export function formatarDiaMes(instante: Date, fuso = FUSO_PADRAO): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, day: '2-digit', month: '2-digit' }).format(
    instante,
  );
}
