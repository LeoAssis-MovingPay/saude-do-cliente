import { describe, expect, it } from 'vitest';
import { AtualizacaoDemanda, AtualizacaoImpedimento, NovaDemanda, NovoImpedimento } from './suporte';

describe('contratos do Suporte', () => {
  it('nova demanda: só o título é obrigatório; o resto tem padrão', () => {
    const d = NovaDemanda.parse({ titulo: '  Cliente sem repasse  ' });
    expect(d).toMatchObject({
      titulo: 'Cliente sem repasse',
      origem: 'manual',
      prioridade: 'media',
      empresa_id: null,
      dono_id: null,
      origem_ref: null,
      prazo_em: null,
    });
  });

  it('nova demanda: recusa título vazio e origem desconhecida', () => {
    expect(NovaDemanda.safeParse({ titulo: '   ' }).success).toBe(false);
    expect(NovaDemanda.safeParse({ titulo: 'x', origem: 'email' }).success).toBe(false);
  });

  it('nova demanda: string vazia vira null (formulário sem empresa/dono)', () => {
    const d = NovaDemanda.parse({ titulo: 'x', empresa_id: '', dono_id: '' });
    expect(d.empresa_id).toBeNull();
    expect(d.dono_id).toBeNull();
  });

  it('atualização de demanda: exige pelo menos um campo e aceita null para limpar', () => {
    expect(AtualizacaoDemanda.safeParse({}).success).toBe(false);
    expect(AtualizacaoDemanda.parse({ dono_id: null })).toEqual({ dono_id: null });
    expect(AtualizacaoDemanda.safeParse({ status: 'bloqueada' }).success).toBe(false);
  });

  it('impedimento: padrão é acesso, afetando o time, sem demandas', () => {
    const i = NovoImpedimento.parse({ titulo: 'Sem acesso ao banco' });
    expect(i).toMatchObject({ tipo: 'acesso', alcance: 'time', origem: 'manual', demanda_ids: [] });
    expect(AtualizacaoImpedimento.safeParse({}).success).toBe(false);
    expect(AtualizacaoImpedimento.parse({ status: 'resolvido', resolucao: '' })).toEqual({
      status: 'resolvido',
      resolucao: null,
    });
  });
});
