import { describe, expect, it } from 'vitest';
import { calcularSaude, faixaDoScore, semDados } from './motor';
import type { SinaisSaude } from './tipos';

const ref = new Date('2026-12-01T11:00:00-03:00');

function sinais(parcial: Partial<SinaisSaude> = {}): SinaisSaude {
  return {
    referencia: ref,
    ticketsAbertos: [],
    reaberturas30d: 0,
    volume: { atual: 0, mediaBase: null },
    primeiraResposta: { mediaSeg: null, mediaGeralSeg: null },
    atritos: [],
    dsmmsAbertos: [],
    ajusteManual: null,
    ...parcial,
  };
}

describe('calcularSaude', () => {
  it('sem sinais negativos, fica em 100 e saudável', () => {
    const r = calcularSaude(sinais());
    expect(r.score).toBe(100);
    expect(r.faixa).toBe('saudavel');
    expect(r.componentes).toEqual([]);
  });

  it('Alfa Pay (exemplo da tela "Como o score funciona") fica em 38', () => {
    const r = calcularSaude(
      sinais({
        ticketsAbertos: [
          { chave: 'SUP-8812', prioridade: 'critica' },
          { chave: 'SUP-8806', prioridade: 'critica' },
          { chave: 'SUP-8730', prioridade: 'media' },
        ],
        volume: { atual: 240, mediaBase: 100 }, // 2,4×
        atritos: [
          {
            id: 'a1',
            titulo: 'Repasse atrasado',
            gravidade: 'alta',
            ocorridoEm: new Date('2026-11-19T11:00:00-03:00'),
            resolvido: false,
          },
          {
            id: 'a2',
            titulo: 'Tom ríspido',
            gravidade: 'media',
            ocorridoEm: new Date('2026-11-04T11:00:00-03:00'),
            resolvido: true,
          },
        ],
        reaberturas30d: 3,
        primeiraResposta: { mediaSeg: 72 * 60, mediaGeralSeg: 38 * 60 }, // 34 min acima
        dsmmsAbertos: ['DSMM-1432'],
      }),
    );
    const porRegra = Object.fromEntries(r.componentes.map((c) => [c.regra, c.pontos]));
    expect(porRegra).toEqual({
      tickets_abertos: 15,
      volume: 12,
      atritos: 11,
      reaberturas: 9,
      primeira_resposta: 7,
      dsmm: 8,
    });
    expect(r.score).toBe(38);
    expect(r.faixa).toBe('risco');
  });

  it('Marcos Lima (exemplo da tela do usuário) fica em 34, com volume e 1ª resposta no teto', () => {
    const r = calcularSaude(
      sinais({
        ticketsAbertos: [
          { chave: 'SUP-8812', prioridade: 'critica' },
          { chave: 'SUP-8799', prioridade: 'alta' },
          { chave: 'SUP-8771', prioridade: 'alta' },
        ],
        volume: { atual: 310, mediaBase: 100 }, // 3,1× → 19, teto 15
        atritos: [
          {
            id: 'a1',
            titulo: 'Repasse atrasado',
            gravidade: 'alta',
            ocorridoEm: new Date('2026-11-19T11:00:00-03:00'),
            resolvido: false,
          },
        ],
        primeiraResposta: { mediaSeg: 100 * 60, mediaGeralSeg: 38 * 60 }, // 62 min → 12,4, teto 10
        dsmmsAbertos: ['DSMM-1432'],
        ajusteManual: { valor: -5, nota: 'muito insatisfeito' },
        reaberturas30d: 1,
      }),
    );
    expect(r.score).toBe(34);
    expect(r.componentes.find((c) => c.regra === 'volume')?.pontos).toBe(15);
    expect(r.componentes.find((c) => c.regra === 'primeira_resposta')?.pontos).toBe(10);
  });

  it('atrito zera depois do prazo da gravidade', () => {
    const antigo = calcularSaude(
      sinais({
        atritos: [
          {
            id: 'x',
            titulo: 'Antigo',
            gravidade: 'baixa',
            ocorridoEm: new Date('2026-10-01T11:00:00-03:00'),
            resolvido: false,
          },
        ],
      }),
    );
    expect(antigo.score).toBe(100);
  });

  it('volume abaixo de 1,2× não penaliza e sem base não compara', () => {
    expect(calcularSaude(sinais({ volume: { atual: 110, mediaBase: 100 } })).score).toBe(100);
    expect(calcularSaude(sinais({ volume: { atual: 999, mediaBase: null } })).score).toBe(100);
  });

  it('ajuste positivo melhora, mas o score nunca passa de 100', () => {
    expect(calcularSaude(sinais({ ajusteManual: { valor: 5, nota: 'elogiou' } })).score).toBe(100);
    const r = calcularSaude(
      sinais({ dsmmsAbertos: ['DSMM-1'], ajusteManual: { valor: 3, nota: 'elogiou o suporte' } }),
    );
    expect(r.score).toBe(95);
  });

  it('o score nunca fica abaixo de 0', () => {
    const r = calcularSaude(
      sinais({
        ticketsAbertos: Array.from({ length: 10 }, (_, i) => ({
          chave: `S-${i}`,
          prioridade: 'critica' as const,
        })),
        volume: { atual: 1000, mediaBase: 10 },
        atritos: [
          { id: 'a', titulo: 'A', gravidade: 'alta', ocorridoEm: ref, resolvido: false },
          { id: 'b', titulo: 'B', gravidade: 'alta', ocorridoEm: ref, resolvido: false },
          { id: 'c', titulo: 'C', gravidade: 'alta', ocorridoEm: ref, resolvido: false },
        ],
        reaberturas30d: 10,
        primeiraResposta: { mediaSeg: 99_999, mediaGeralSeg: 60 },
        dsmmsAbertos: ['D1', 'D2', 'D3'],
        ajusteManual: { valor: -5, nota: 'x' },
      }),
    );
    expect(r.score).toBe(0);
  });

  it('faixas: 49 risco, 50 atenção, 75 saudável', () => {
    expect(faixaDoScore(49)).toBe('risco');
    expect(faixaDoScore(50)).toBe('atencao');
    expect(faixaDoScore(74)).toBe('atencao');
    expect(faixaDoScore(75)).toBe('saudavel');
  });
});

describe('semDados', () => {
  it('nada para medir: sem dados', () => {
    expect(semDados(sinais())).toBe(true);
  });
  it('qualquer sinal (mensagens, base, ticket, atrito, ajuste) já conta como dado', () => {
    expect(semDados(sinais({ volume: { atual: 3, mediaBase: null } }))).toBe(false);
    expect(semDados(sinais({ volume: { atual: 0, mediaBase: 12 } }))).toBe(false);
    expect(semDados(sinais({ ticketsAbertos: [{ chave: 'SUP-1', prioridade: 'baixa' }] }))).toBe(false);
    expect(semDados(sinais({ ajusteManual: { valor: 2, nota: 'elogio' } }))).toBe(false);
  });
});
