import { describe, expect, it } from 'vitest';
import {
  CONFIG_PADRAO,
  type DiaDaRegistradora,
  type SinaisSaude,
  avaliarRegistradora,
  calcularSaude,
  diasUteisAntes,
  indicesDeUso,
  mediana,
  nivelDeUso,
  semDados,
  variacaoDeUso,
} from './index';

const SINAIS: SinaisSaude = {
  referencia: new Date('2026-12-24T12:00:00Z'),
  ticketsAbertos: [],
  reaberturas30d: 0,
  volume: { atual: 10, mediaBase: 10 },
  primeiraResposta: { mediaSeg: null, mediaGeralSeg: null },
  atritos: [],
  supParados: [],
  primeiraRespostaJira: { mediaSeg: null, n: 0, mediaGeralSeg: null },
  dsmmBugs: [],
  entregas: [],
  elogios: [],
  ajusteManual: null,
};
const HOJE = '2026-12-24'; // quinta
const dia = (
  d: string,
  urs: number,
  aceitas: number,
  parcelas: number | null = null,
  com = parcelas,
): DiaDaRegistradora => ({
  dia: d,
  urs,
  aceitas,
  parcelas,
  parcelasComUr: com,
});
const avaliar = (dias: DiaDaRegistradora[], credencial: 'ok' | 'recusada' | 'sem_token' = 'ok') =>
  avaliarRegistradora({ dias, credencial }, HOJE, CONFIG_PADRAO.registradora, CONFIG_PADRAO.faixas);

describe('índice de uso', () => {
  const xs = [
    { id: 'a', transacoes: 900, urs: 5 },
    { id: 'b', transacoes: 500, urs: null },
    { id: 'c', transacoes: 100, urs: 90 },
    { id: 'd', transacoes: 10, urs: null },
    { id: 'e', transacoes: null, urs: null },
  ];
  it('é a posição na carteira, e a UR só soma', () => {
    const r = indicesDeUso(xs, 60);
    expect(r.get('a')).toBe(100); // pouca UR não derruba
    expect(r.get('b')).toBe(67);
    expect(r.get('c')).toBe(60); // 33 em transações, 100 em URs
    expect(r.get('d')).toBe(0);
    expect(r.has('e')).toBe(false); // sem dado: peso neutro
  });
  it('nível pelo mínimo', () => {
    const ns = [{ minimo: 90 }, { minimo: 50 }, { minimo: 0 }];
    expect(nivelDeUso(89, ns)).toBe(ns[1]);
    expect(nivelDeUso(undefined, ns)).toBeNull();
  });
});

describe('queda de uso', () => {
  const m = (...v: number[]) => new Map(v.map((x, i) => [`2026-${String(8 + i).padStart(2, '0')}`, x]));
  it('compara com a média dos 3 meses e ignora cliente novo', () => {
    expect(variacaoDeUso(m(100, 100, 100, 50), '2026-11')).toBe(-50);
    expect(variacaoDeUso(m(0, 100, 100, 50), '2026-11')).toBeNull();
    expect(variacaoDeUso(new Map([['2026-11', 5]]), '2026-11')).toBeNull();
    expect(mediana([3, -10, 1000])).toBe(3);
    expect(mediana([])).toBe(0);
  });
  it('desconta a carteira e respeita o máximo', () => {
    const s = (pct: number, medianaCarteira = 0) =>
      calcularSaude({ ...SINAIS, variacaoUso: { pct, medianaCarteira } }).score;
    expect(s(-19)).toBe(100);
    expect(s(-20)).toBe(95);
    expect(s(-35)).toBe(90);
    expect(s(-100)).toBe(85);
    expect(s(-35, -20)).toBe(100); // mês fraco para todos
    expect(s(40)).toBe(100);
  });
});

describe('registradora', () => {
  it('dias úteis antes', () => {
    expect(diasUteisAntes(HOJE, 2)).toBe('2026-12-22');
    expect(diasUteisAntes('2026-12-21', 2)).toBe('2026-12-17');
  });
  it('em dia, e o que é recente ainda não conta', () => {
    const r = avaliar([dia('2026-12-22', 100, 99, 500, 499), dia('2026-12-23', 50, 0, 300, 0)]);
    expect(r).toMatchObject({ nota: 100, situacao: 'em_dia', critico: null, urs: 100, paradas: 1 });
  });
  it('parcela sem UR tira ponto', () => {
    const r = avaliar([dia('2026-12-22', 100, 100, 1000, 900)]);
    expect(r).toMatchObject({ nota: 64, situacao: 'atencao' });
  });
  it('quase tudo parado ou credencial recusada é crítico', () => {
    expect(avaliar([dia('2026-12-22', 100, 0)])).toMatchObject({ nota: 25, situacao: 'critico' });
    expect(avaliar([dia('2026-12-22', 100, 100)], 'recusada')).toMatchObject({
      nota: 25,
      situacao: 'critico',
    });
    expect(avaliar([dia('2026-12-22', 3, 0)]).critico).toBeNull(); // pouquíssimas URs
  });
  it('um quarto do limite crítico de URs paradas já é atenção', () => {
    const r = avaliar([dia('2026-12-22', 100, 70)]);
    expect(r.critico).toBeNull();
    expect(r.situacao).toBe('atencao');
  });
  it('vende e não gera UR', () => {
    const sem = ['22', '21', '18'].map((d) => dia(`2026-12-${d}`, 0, 0, 40, 0));
    const r = avaliar([...sem, dia('2026-12-19', 0, 0), dia('2026-12-17', 20, 20, 40, 40)]);
    expect(r).toMatchObject({ diasSemUr: 3, situacao: 'critico' });
    expect(avaliar([dia('2026-12-22', 0, 0), dia('2026-12-21', 0, 0)]).situacao).toBe('sem_dados'); // sem saber das vendas
  });
  it('o caso crítico desconta da saúde e conta como dado', () => {
    const s = { ...SINAIS, volume: { atual: 0, mediaBase: null }, registradoraCritica: { motivo: 'x' } };
    expect(calcularSaude(s).score).toBe(85);
    expect(semDados(s)).toBe(false);
  });
});
