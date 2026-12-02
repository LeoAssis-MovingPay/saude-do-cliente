import { describe, expect, it } from 'vitest';
import {
  NIVEIS_PADRAO,
  PRIORIDADE_PADRAO,
  calcularPrioridade,
  classeDaPrioridade,
  nivelDoTpv,
  resumirTpv,
  somarMeses,
  ultimoMesFechado,
} from './prioridade';

const MI = 100_000_000;

describe('TPV e prioridade', () => {
  it('nível pelo maior mínimo alcançado', () => {
    expect(nivelDoTpv(18.4 * MI, NIVEIS_PADRAO)?.letra).toBe('A');
    expect(nivelDoTpv(10 * MI, NIVEIS_PADRAO)?.letra).toBe('A');
    expect(nivelDoTpv(9.99 * MI, NIVEIS_PADRAO)?.letra).toBe('B');
    expect(nivelDoTpv(0.6 * MI, NIVEIS_PADRAO)?.letra).toBe('D');
    expect(nivelDoTpv(0, NIVEIS_PADRAO)?.letra).toBe('E');
    expect(nivelDoTpv(null, NIVEIS_PADRAO)).toBeNull();
  });

  it('prioridade = (100 − saúde) × peso, até 100', () => {
    expect(calcularPrioridade(38, 1.5)).toEqual({ falta: 62, valor: 93, classe: 'P1' });
    expect(calcularPrioridade(38, 0.8)).toEqual({ falta: 62, valor: 50, classe: 'P2' });
    expect(calcularPrioridade(10, 1.5).valor).toBe(100);
    expect(calcularPrioridade(93, 1).classe).toBe('P5');
    // sem score: falta fixa de 25, só para a ordem (sem dados não é P1 só por movimentar muito)
    expect(calcularPrioridade(null, 1.5)).toEqual({ falta: 25, valor: 38, classe: 'P3' });
  });

  it('limites P1–P5', () => {
    expect(
      ['70', '69', '50', '49', '30', '29', '15', '14'].map((v) => classeDaPrioridade(Number(v))),
    ).toEqual(['P1', 'P2', 'P2', 'P3', 'P3', 'P4', 'P4', 'P5']);
  });

  it('mês fechado e aritmética de meses', () => {
    expect(ultimoMesFechado(new Date('2026-12-02T12:00:00Z'))).toBe('2026-11');
    expect(ultimoMesFechado(new Date('2027-01-15T12:00:00Z'))).toBe('2026-12');
    expect(somarMeses('2026-01', -1)).toBe('2025-12');
  });

  it('resumo: variação, média e alerta de queda', () => {
    const meses = new Map([
      ['2026-08', 23 * MI],
      ['2026-09', 22 * MI],
      ['2026-10', 21 * MI],
      ['2026-11', 14 * MI],
    ]);
    const r = resumirTpv(meses, '2026-11');
    expect(r.atual).toBe(14 * MI);
    expect(r.variacaoPct).toBe(-33.3);
    expect(r.mediaAnterior3).toBe(22 * MI);
    expect(r.vsMediaPct).toBe(-36.4);
    expect(r.alertaQueda).toBe(true);
    expect(r.referencia).toBe(14 * MI);
    expect(resumirTpv(meses, '2026-11', { ...PRIORIDADE_PADRAO, janela: 'media_3m' }).referencia).toBe(
      19 * MI,
    );
    // sem o mês de referência: sem TPV atual
    expect(resumirTpv(meses, '2026-12').atual).toBeNull();
  });
});
