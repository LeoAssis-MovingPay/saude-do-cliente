import { describe, expect, it } from 'vitest';
import { deveAbrir } from './criticos.service';

const agora = new Date('2026-12-29T12:00:00Z');
const ha = (dias: number) => new Date(agora.getTime() - dias * 86_400_000);

describe('caso crítico vira demanda', () => {
  it('abre na primeira vez e quando a demanda foi apagada', () => {
    expect(deveAbrir(undefined, 7, agora)).toBe(true);
    expect(deveAbrir({ status: null, fechada_em: null }, 7, agora)).toBe(true);
  });
  it('não repete com a demanda aberta ou descartada', () => {
    expect(deveAbrir({ status: 'triagem', fechada_em: ha(30) }, 7, agora)).toBe(false);
    expect(deveAbrir({ status: 'descartada', fechada_em: ha(30) }, 7, agora)).toBe(false);
  });
  it('concluída só volta depois do prazo, e nunca com prazo zero', () => {
    expect(deveAbrir({ status: 'concluida', fechada_em: ha(3) }, 7, agora)).toBe(false);
    expect(deveAbrir({ status: 'concluida', fechada_em: ha(7) }, 7, agora)).toBe(true);
    expect(deveAbrir({ status: 'concluida', fechada_em: ha(90) }, 0, agora)).toBe(false);
  });
});
