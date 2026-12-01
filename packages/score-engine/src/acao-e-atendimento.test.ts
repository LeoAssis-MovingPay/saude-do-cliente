import { describe, expect, it } from 'vitest';
import { type EntradaAcao, prioridadeMaior, sugerirAcao } from './acao-sugerida';
import { calcularTemposAtendimento } from './atendimento';
import { diaLocal } from './util/tempo';

const empresaBase: EntradaAcao['empresa'] = {
  id: 'emp_alfapay',
  nome: 'Alfa Pay',
  score: 38,
  faixa: 'risco',
  tendencia7d: -17,
  componentes: [
    { regra: 'tickets_abertos', fonte: 'Jira', texto: '2 tickets críticos abertos', pontos: 15, maximo: 20 },
    {
      regra: 'volume',
      fonte: 'WhatsApp + Jira',
      texto: 'Interações 2,4× acima da média própria',
      pontos: 12,
      maximo: 15,
    },
  ],
  temCriticoAberto: true,
  temAtritoAltoAtivo: true,
};

describe('sugerirAcao', () => {
  it('Risco com ticket crítico vira urgent, com nota e labels', () => {
    const a = sugerirAcao({ dia: '2026-12-01', empresa: empresaBase, notaJaRegistrada: false });
    expect(a.prioridade_chatwoot).toBe('urgent');
    expect(a.labels).toEqual(['saude-risco']);
    expect(a.nota.gerar).toBe(true);
    expect(a.nota.chave).toBe('emp_alfapay:2026-12-01');
    expect(a.nota.pontos[0]).toBe('Empresa em Risco (38), caiu 17 na semana');
  });

  it('Risco sem crítico nem atrito alto vira high', () => {
    const a = sugerirAcao({
      dia: '2026-12-01',
      empresa: { ...empresaBase, temCriticoAberto: false, temAtritoAltoAtivo: false },
      notaJaRegistrada: false,
    });
    expect(a.prioridade_chatwoot).toBe('high');
  });

  it('usuário pior que a empresa puxa a prioridade', () => {
    const a = sugerirAcao({
      dia: '2026-12-01',
      empresa: {
        ...empresaBase,
        score: 80,
        faixa: 'saudavel',
        temCriticoAberto: false,
        temAtritoAltoAtivo: false,
      },
      usuario: { score: 60, faixa: 'atencao', motivoPrincipal: 'repasse' },
      notaJaRegistrada: false,
    });
    expect(a.prioridade_chatwoot).toBe('medium');
    expect(a.labels).toEqual(['saude-atencao', 'repasse']);
  });

  it('saudável não mexe em prioridade nem gera nota', () => {
    const a = sugerirAcao({
      dia: '2026-12-01',
      empresa: { ...empresaBase, score: 90, faixa: 'saudavel', tendencia7d: 2 },
      notaJaRegistrada: false,
    });
    expect(a.prioridade_chatwoot).toBeNull();
    expect(a.nota.gerar).toBe(false);
  });

  it('não gera segunda nota no mesmo dia', () => {
    const a = sugerirAcao({ dia: '2026-12-01', empresa: empresaBase, notaJaRegistrada: true });
    expect(a.nota.gerar).toBe(false);
    expect(a.nota.pontos).toEqual([]);
  });

  it('prioridade só sobe', () => {
    expect(prioridadeMaior('urgent', 'high')).toBe(true);
    expect(prioridadeMaior('medium', 'high')).toBe(false);
    expect(prioridadeMaior('medium', null)).toBe(true);
  });
});

describe('calcularTemposAtendimento', () => {
  const t = (iso: string) => new Date(iso);

  it('em grupo, conta da 1ª mensagem do cliente até a 1ª do suporte depois dela', () => {
    const r = calcularTemposAtendimento([
      { msgId: '3', telefone: '+5511999990099', lado: 'suporte', enviadaEm: t('2026-11-30T19:52:40-03:00') },
      { msgId: '1', telefone: '+5511999990001', lado: 'cliente', enviadaEm: t('2026-11-30T17:42:10-03:00') },
      { msgId: '2', telefone: '+5511999990002', lado: 'cliente', enviadaEm: t('2026-11-30T17:50:00-03:00') },
    ]);
    expect(r.telefoneQueEsperou).toBe('+5511999990001');
    expect(r.primeiraRespostaSeg).toBe(2 * 3600 + 10 * 60 + 30);
    expect(r.mensagensCliente).toBe(2);
  });

  it('sem resposta ainda, tempo é nulo', () => {
    const r = calcularTemposAtendimento([
      { msgId: '1', telefone: '+5511999990001', lado: 'cliente', enviadaEm: t('2026-11-30T17:42:10-03:00') },
    ]);
    expect(r.primeiraRespostaSeg).toBeNull();
  });

  it('dia local respeita o fuso de São Paulo', () => {
    expect(diaLocal(t('2026-12-01T01:30:00Z'))).toBe('2026-11-30');
  });
});
