import { describe, expect, it } from 'vitest';
import { acaoDaRevisao } from './encerramento';
import { lerRegras } from './regras-suporte';

describe('encerramento', () => {
  it('só mexe no que é de alguém quando a regra manda', () => {
    expect(acaoDaRevisao('sem_dono', { dono_id: null })).toBe('concluir');
    expect(acaoDaRevisao('sem_dono', { dono_id: 'c1' })).toBe('sugerir');
    expect(acaoDaRevisao('sugerir', { dono_id: null })).toBe('sugerir');
    expect(acaoDaRevisao('todas', { dono_id: 'c1' })).toBe('concluir');
  });
  it('regras salvas antes do encerramento ganham o padrão', () => {
    expect(lerRegras({ rotina: { intervalo_min: 15 } })).toMatchObject({
      rotina: { intervalo_min: 15 },
      encerramento: { ativa: true, ia: true, intervalo_h: 2, dias_parada: 30, demandas: 'sem_dono' },
    });
  });
});
