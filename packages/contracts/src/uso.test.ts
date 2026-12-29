import { describe, expect, it } from 'vitest';
import { RegrasUso } from './uso.js';

describe('RegrasUso', () => {
  it('sem escolha salva, a prioridade é pelo uso', () => {
    const { prioridade_por: _, ...resto } = RegrasUso.parse({});
    expect(RegrasUso.parse(resto).prioridade_por).toBe('uso');
  });
});
