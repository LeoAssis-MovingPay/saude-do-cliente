import { describe, expect, it } from 'vitest';
import { estadoDaRotina } from './rotinas';

const agora = new Date('2026-12-24T15:00:00Z');
const m = (min: number) => new Date(agora.getTime() - min * 60_000);
type R = Parameters<typeof estadoDaRotina>[0];
const estado = (r: Partial<R>) =>
  estadoDaRotina(
    {
      id: 'tpv',
      pedido_em: null,
      pedido_por: null,
      completo: false,
      inicio_em: null,
      atualizado_em: null,
      fim_em: null,
      ok: null,
      ok_em: null,
      progresso: null,
      mensagem: null,
      ...r,
    },
    agora,
  );

describe('estado das atualizações', () => {
  it('do pedido ao resultado', () => {
    expect(estado({}).estado).toBe('nunca');
    expect(estado({ pedido_em: m(2) }).estado).toBe('na_fila');
    expect(estado({ pedido_em: m(9), inicio_em: m(5), atualizado_em: m(1), progresso: 40 })).toMatchObject({
      estado: 'rodando',
      progresso: 40,
    });
    expect(estado({ inicio_em: m(9), fim_em: m(1), atualizado_em: m(1), ok: true }).estado).toBe('ok');
    expect(estado({ inicio_em: m(9), fim_em: m(1), atualizado_em: m(1), ok: false }).estado).toBe('erro');
  });
  it('avisa quando o servidor não busca o pedido e quando a rodada morre no meio', () => {
    expect(estado({ pedido_em: m(20) }).mensagem).toContain('--pedidos');
    expect(estado({ inicio_em: m(90), atualizado_em: m(60) }).estado).toBe('parada');
    // pediram de novo depois que ela morreu
    expect(estado({ pedido_em: m(1), inicio_em: m(90), atualizado_em: m(60) }).estado).toBe('na_fila');
  });
});
