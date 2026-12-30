import { describe, expect, it } from 'vitest';
import { ContextoDemanda, FotoConversas } from './suporte';

const quando = '2026-12-29T12:00:00-03:00';

describe('trecho comprido é cortado, não recusado', () => {
  it('no contexto da demanda, sem deixar meio emoji', () => {
    const t = (texto: string) =>
      ContextoDemanda.parse({ trechos: [{ quando, lado: 'cliente', texto }] }).trechos[0]?.texto;
    expect(t('a'.repeat(1500))).toHaveLength(1000);
    expect(t(`${'a'.repeat(999)}🙏`)).toBe('a'.repeat(999));
    expect(t('🙏'.repeat(500))).toBe('🙏'.repeat(500));
    expect(() => t('   ')).toThrow();
  });

  it('na foto das conversas', () => {
    const c = { conversa_ref: '1', ultima_msg_ref: '2', ultima_em: quando };
    const ler = (trecho?: string | null) =>
      FotoConversas.parse({ conversas: [{ ...c, trecho }] }).conversas[0]?.trecho;
    expect(ler('🙏'.repeat(300))).toHaveLength(400);
    expect(ler(null)).toBeNull();
    expect(ler(undefined)).toBeNull();
    expect(ler('  ')).toBeNull();
  });
});
