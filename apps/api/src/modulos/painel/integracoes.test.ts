import { describe, expect, it } from 'vitest';
import { type Conexao, type EntradaIntegracoes, avaliarIntegracoes } from './integracoes';

const agora = new Date('2026-12-02T15:00:00Z');
const h = (n: number) => new Date(agora.getTime() - n * 3_600_000);
const base = (m: Partial<EntradaIntegracoes> = {}): EntradaIntegracoes => ({
  agora,
  conexoes: new Map(),
  lotes: new Map(),
  tpv: { ultimo: null, mes: null },
  mesFechado: '2026-11',
  mesAnterior: '2026-10',
  diaDoMes: 2,
  ciclo: null,
  syncAtivo: false,
  ...m,
});
const luz = (e: EntradaIntegracoes, id: string) => avaliarIntegracoes(e).find((i) => i.id === id)?.luz;

describe('luzes das integrações', () => {
  it('lote: verde em dia, amarelo atrasado ou com rejeitados, vermelho parado ou nunca', () => {
    expect(luz(base(), 'whatsapp')).toBe('vermelho');
    const l = (horas: number, rejeitados = 0) =>
      base({
        lotes: new Map([['whatsapp', { ultimo: h(horas), rejeitados_24h: rejeitados, lotes_24h: 1 }]]),
      });
    expect(luz(l(3), 'whatsapp')).toBe('verde');
    expect(luz(l(3, 2), 'whatsapp')).toBe('amarelo');
    expect(luz(l(40), 'whatsapp')).toBe('amarelo');
    expect(luz(l(100), 'whatsapp')).toBe('vermelho');
  });
  it('banco: cinza sem verificar, vermelho sem conexão, amarelo com verificação ou dados atrasados', () => {
    expect(luz(base(), 'mysql')).toBe('cinza');
    const c = (m: Partial<Conexao> = {}) =>
      base({
        conexoes: new Map([
          [
            'mysql',
            {
              ok: true,
              latencia_ms: 90,
              erro: null,
              desde: h(9),
              verificado_em: h(0.2),
              dados_em: h(7),
              ...m,
            },
          ],
        ]),
      });
    expect(luz(c(), 'mysql')).toBe('verde');
    expect(luz(c({ dados_em: null }), 'mysql')).toBe('verde');
    expect(luz(c({ dados_em: h(90) }), 'mysql')).toBe('amarelo');
    expect(luz(c({ verificado_em: h(3) }), 'mysql')).toBe('amarelo');
    expect(luz(c({ verificado_em: h(30) }), 'mysql')).toBe('vermelho');
    expect(luz(c({ ok: false, erro: 'não respondeu' }), 'mysql')).toBe('vermelho');
    expect(luz(c(), 'mongodb')).toBe('cinza');
  });
  it('TPV: mês fechado chegou; até o dia 10 o anterior ainda vale', () => {
    expect(luz(base({ tpv: { ultimo: h(5), mes: '2026-11' } }), 'tpv')).toBe('verde');
    expect(luz(base({ tpv: { ultimo: h(5), mes: '2026-10' } }), 'tpv')).toBe('verde');
    expect(luz(base({ diaDoMes: 15, tpv: { ultimo: h(5), mes: '2026-10' } }), 'tpv')).toBe('amarelo');
    expect(luz(base({ tpv: { ultimo: h(5), mes: '2026-08' } }), 'tpv')).toBe('vermelho');
  });
  it('sync: cinza desligado; ligado segue o último ciclo', () => {
    expect(luz(base(), 'sync')).toBe('cinza');
    const ciclo = (status: string, horas: number) =>
      base({ syncAtivo: true, ciclo: { status, iniciado_em: h(horas), erro: null, simulado: false } });
    expect(luz(ciclo('ok', 2), 'sync')).toBe('verde');
    expect(luz(ciclo('parcial', 2), 'sync')).toBe('amarelo');
    expect(luz(ciclo('ok', 30), 'sync')).toBe('vermelho');
  });
});
