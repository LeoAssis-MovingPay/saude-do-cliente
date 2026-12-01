import { describe, expect, it } from 'vitest';
import { LookupQuery, LoteWhatsapp, RegistroEntrada, Sugestao, telefoneDeJid } from './index';

describe('contratos do Grok', () => {
  it('aceita o lote de WhatsApp do documento do Grok', () => {
    const r = LoteWhatsapp.safeParse({
      lote_id: 'grok-2026-11-30-whatsapp',
      conversas: [
        {
          conversa_id: '120363xxxx@g.us',
          chatwoot_conversation_id: 99812,
          tipo: 'grupo',
          participantes: [
            { telefone: '+5511999990001', lado: 'cliente' },
            { telefone: '+5511999990099', lado: 'suporte' },
          ],
          atendimentos: [
            {
              atendimento_ref: '120363xxxx@g.us#2026-11-30T17:42',
              motivo: 'repasse',
              mensagens: [
                { msg_id: '3EB0A1', telefone: '+5511999990001', enviada_em: '2026-11-30T17:42:10-03:00' },
                {
                  msg_id: '3EB0B2',
                  telefone: '+5511999990099',
                  enviada_em: '2026-11-30T19:52:40-03:00',
                  responde_a: '3EB0A1',
                },
              ],
            },
          ],
        },
      ],
    });
    expect(r.success).toBe(true);
  });

  it('recusa telefone que não dá para entender', () => {
    const r = LoteWhatsapp.safeParse({
      lote_id: 'x-1',
      conversas: [
        { conversa_id: 'abc', tipo: 'direta', participantes: [{ telefone: '12345', lado: 'cliente' }] },
      ],
    });
    expect(r.success).toBe(false);
  });

  it('normaliza telefone na entrada (sem 9º dígito)', () => {
    const r = LoteWhatsapp.parse({
      lote_id: 'x-2',
      conversas: [
        {
          conversa_id: 'abc',
          tipo: 'direta',
          participantes: [{ telefone: '+551199990001', lado: 'cliente' }],
        },
      ],
    });
    expect(r.conversas[0]?.participantes[0]?.telefone).toBe('+5511999990001');
  });

  it('recusa atrito com confiança abaixo de 0.6', () => {
    const r = Sugestao.safeParse({
      tipo: 'atrito',
      chave: 'atrito:x',
      gravidade: 'alta',
      titulo: 'Ameaçou sair',
      evidencia: { trecho: '...' },
      confianca: 0.4,
    });
    expect(r.success).toBe(false);
  });

  it('lookup exige exatamente um identificador', () => {
    expect(LookupQuery.safeParse({}).success).toBe(false);
    expect(LookupQuery.safeParse({ telefone: '+5511999990001', grupo_jid: 'x@g.us' }).success).toBe(false);
    expect(LookupQuery.safeParse({ chatwoot_contact_id: '4821' }).success).toBe(true);
  });

  it('converte remoteJid da Evolution', () => {
    expect(telefoneDeJid('5511999990001@s.whatsapp.net')).toBe('+5511999990001');
    expect(telefoneDeJid('120363xxxx@g.us')).toBeNull();
  });
});

import { normalizarNome, normalizarTelefone } from './index';

describe('normalizarTelefone', () => {
  it.each([
    ['(11) 99999-0001', '+5511999990001'],
    ['11999990001', '+5511999990001'],
    ['011999990001', '+5511999990001'],
    ['5511999990001', '+5511999990001'],
    ['+55 11 99999-0001', '+5511999990001'],
    ['5511999990001@s.whatsapp.net', '+5511999990001'],
    ['1133334444', '+551133334444'],
    ['+551199990001', '+5511999990001'],
    ['551199990001', '+5511999990001'],
    ['1199990001', '+5511999990001'],
    ['5511999990001@s.whatsapp.net', '+5511999990001'],
    ['+551133334444', '+551133334444'],
    ['+15551234567', '+15551234567'],
    ['NULL', null],
    ['850', null],
    ['+551199999000112', null], // 15 dígitos com 55: lixo
    ['', null],
  ])('%s → %s', (entrada, esperado) => {
    expect(normalizarTelefone(entrada === 'NULL' ? null : entrada)).toBe(esperado);
  });

  it('normaliza nomes para comparação', () => {
    expect(normalizarNome('  Alfa Páy | Suporte ')).toBe('alfa pay suporte');
  });
});

describe('entrada de clientes', () => {
  it('aceita os três tipos com as refs combinadas com o Grok', () => {
    for (const r of [
      { tipo: 'empresa', ref: 'customer:135', nome: 'Alfa Pay', situacao: 1 },
      { tipo: 'grupo', ref: 'jid:120363111@g.us', nome: 'Alfa | Suporte', empresa_ref: 'customer:135' },
      { tipo: 'usuario', ref: 'tel:+5511999990001', nome: 'Marcos', grupos: ['120363111@g.us'] },
      { tipo: 'usuario', ref: 'planilha:77', nome: 'Ana', empresa_ref: 'customer:135', situacao: '0' },
      { tipo: 'usuario', ref: 'chatwoot:555', nome: null, interno: true },
    ]) {
      expect(RegistroEntrada.safeParse(r).success).toBe(true);
    }
  });

  it('recusa ref fora do combinado', () => {
    expect(RegistroEntrada.safeParse({ tipo: 'usuario', ref: '5511999990001' }).success).toBe(false);
    expect(RegistroEntrada.safeParse({ tipo: 'grupo', ref: 'jid:123@s.whatsapp.net' }).success).toBe(false);
    expect(RegistroEntrada.safeParse({ tipo: 'empresa', ref: 'emp_1', nome: 'X' }).success).toBe(false);
  });
});
