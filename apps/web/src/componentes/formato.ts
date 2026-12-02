/** 2280 → "38 min"; 12000 → "3h20"; 40 → "40 s". */
export function duracao(seg: number | null | undefined): string {
  if (seg == null) return '—';
  if (seg < 60) return `${seg} s`;
  const min = Math.round(seg / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}
