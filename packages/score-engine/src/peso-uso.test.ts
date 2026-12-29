import { describe, expect, it } from 'vitest';
import { CONFIG_PADRAO, calcularSaude, lerConfigScore } from './index';
import type { SinaisSaude } from './tipos';

const atrito: SinaisSaude['atritos'][number] = {
  id: 'a',
  titulo: 'Repasse',
  gravidade: 'alta',
  ocorridoEm: new Date('2026-12-01T12:00:00Z'),
  resolvido: false,
};
const base: SinaisSaude = {
  referencia: new Date('2026-12-01T12:00:00Z'),
  ticketsAbertos: [],
  reaberturas30d: 0,
  volume: { atual: 0, mediaBase: null },
  primeiraResposta: { mediaSeg: null, mediaGeralSeg: null },
  primeiraRespostaJira: { mediaSeg: null, n: 0, mediaGeralSeg: null },
  atritos: [atrito],
  supParados: [],
  dsmmBugs: [],
  entregas: [],
  elogios: [],
  ajusteManual: null,
};
const pontos = (s: Partial<SinaisSaude>, c = CONFIG_PADRAO) =>
  calcularSaude({ ...base, ...s }, c).componentes.map((x) => x.pontos);

describe('peso pelo uso', () => {
  it('o mesmo atrito pesa mais em quem usa mais, e o normal sem dado de uso', () => {
    expect(pontos({ nivelUso: 'A' })).toEqual([16]); // 12 × 1,3
    expect(pontos({ nivelUso: 'C' })).toEqual([12]);
    expect(pontos({ nivelUso: 'E' })).toEqual([10]); // 12 × 0,8
    expect(pontos({ nivelUso: null })).toEqual([12]);
  });

  it('não passa do limite do sinal e não mexe em sinal desmarcado nem em bônus', () => {
    const muitos = Array.from({ length: 3 }, (_, i) => ({ ...atrito, id: String(i) }));
    expect(pontos({ nivelUso: 'A', atritos: muitos })).toEqual([30]);
    const sem = {
      ...CONFIG_PADRAO,
      pesoUso: { ...CONFIG_PADRAO.pesoUso, sinais: { ...CONFIG_PADRAO.pesoUso.sinais, atritos: false } },
    };
    expect(pontos({ nivelUso: 'A' }, sem)).toEqual([12]);
    expect(pontos({ nivelUso: 'A', atritos: [], elogios: [{ ocorridoEm: base.referencia }] })).toEqual([-3]);
  });

  it('config salva antes desta regra herda o peso padrão', () => {
    const { pesoUso: _, ...antiga } = CONFIG_PADRAO;
    expect(lerConfigScore(antiga).pesoUso).toEqual(CONFIG_PADRAO.pesoUso);
  });
});
