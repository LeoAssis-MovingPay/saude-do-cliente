import { describe, expect, it } from 'vitest';
import {
  AtualizacaoDemanda,
  type DadosRascunho,
  NovaDemanda,
  REGRAS_PADRAO,
  faseDsmm,
  nivelMassa,
  normalizarAssunto,
  painelDaOrigem,
  rascunhoDsmm,
} from './index';

const base: DadosRascunho = {
  titulo: 'Repasse não caiu',
  descricao: 'texto livre',
  prioridade: 'alta',
  empresa_nome: 'Alfa Pay',
  customer_id: '147',
  ticket_chave: 'SUP-10',
  solicitante: 'Ana',
  origem_link: 'https://chat/1',
  contexto: null,
};

describe('DSMM', () => {
  it('rascunho no modelo CLIENTE (id) - problema', () => {
    const r = rascunhoDsmm(base);
    expect(r.titulo).toBe('ALFA PAY (147) - Repasse não caiu');
    expect(r.problema).toBe('texto livre');
    expect(r.observacoes).toContain('SUP-10');
    expect(rascunhoDsmm({ ...base, titulo: 'Alfa Pay - erro' }).titulo).toBe('Alfa Pay - erro');
  });

  it('evidências trazem só o que o cliente disse', () => {
    const c = NovaDemanda.parse({
      titulo: 'x',
      contexto: {
        problema: 'P',
        trechos: [
          { quando: '2026-12-23T12:00:00Z', autor: 'Ana', lado: 'cliente', texto: 'NSU 1' },
          { quando: '2026-12-23T12:05:00Z', autor: 'Leo', lado: 'suporte', texto: 'vou ver' },
        ],
      },
    }).contexto;
    const r = rascunhoDsmm({ ...base, contexto: c });
    expect(r.evidencias).toMatch(/^\[23\/12,? 09:00\] Ana: NSU 1$/);
    expect(r.problema).toBe('P');
  });

  it('fase pelo status do Jira', () => {
    expect(faseDsmm('Refinament', 'new')).toBe('dev');
    expect(faseDsmm('Production Validation', 'indeterminate')).toBe('validacao');
    expect(faseDsmm('Concluído', 'done')).toBe('concluida');
    expect(faseDsmm('Concluído', 'done', 'Não será feito')).toBe('encerrada');
  });
});

it('cada log vai para a tela do seu modo', () => {
  expect(['grok.demandas', 'suporte.dsmm', 'Suporte'].map(painelDaOrigem)).toEqual(Array(3).fill('suporte'));
  expect(['grok.whatsapp', 'grok.jira', 'grok', 'suportex'].map(painelDaOrigem)).toEqual(
    Array(4).fill('saude'),
  );
});

describe('assunto e problema em massa', () => {
  it('normaliza o assunto', () => {
    expect(normalizarAssunto(' Repasse  Atrasado! ')).toBe('repasse-atrasado');
    expect(NovaDemanda.parse({ titulo: 'x', assunto: 'Conciliação' }).assunto).toBe('conciliacao');
  });
  it('mais de 10 é massa; 3 empresas é possível', () => {
    const limites = REGRAS_PADRAO.massa;
    expect(nivelMassa(10, 2, limites)).toBeNull();
    expect(nivelMassa(11, 1, limites)).toBe('massa');
    expect(nivelMassa(3, 3, limites)).toBe('possivel');
  });
  it('campo que não veio continua de fora (não apaga)', () => {
    expect(AtualizacaoDemanda.parse({ titulo: 'novo' })).toEqual({ titulo: 'novo' });
    expect(AtualizacaoDemanda.parse({ dsmm_chave: 'dsmm-9' })).toEqual({ dsmm_chave: 'DSMM-9' });
    expect(AtualizacaoDemanda.safeParse({ dsmm_chave: 'SUP-9' }).success).toBe(false);
  });
});
