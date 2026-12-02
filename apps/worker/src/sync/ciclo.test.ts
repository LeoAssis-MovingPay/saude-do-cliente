import { describe, expect, it } from 'vitest';
import { inicioDaLeitura, statusDoCiclo } from './ciclo';

describe('ciclo do sync', () => {
  it('status do ciclo a partir das fontes', () => {
    expect(statusDoCiclo(['ok', 'ok'])).toBe('ok');
    expect(statusDoCiclo(['ok', 'erro'])).toBe('parcial');
    expect(statusDoCiclo(['ok', 'pulado'])).toBe('parcial');
    expect(statusDoCiclo(['erro', 'pulado'])).toBe('erro');
    expect(statusDoCiclo([])).toBe('erro');
  });

  it('a leitura volta a sobreposição antes do cursor; sem cursor começa do zero', () => {
    expect(inicioDaLeitura({ ate: '2026-12-02T14:00:00.000Z' }, 30)?.toISOString()).toBe(
      '2026-12-02T13:30:00.000Z',
    );
    expect(inicioDaLeitura(null, 30)).toBeNull();
    expect(inicioDaLeitura({ ate: 'lixo' }, 30)).toBeNull();
  });
});
