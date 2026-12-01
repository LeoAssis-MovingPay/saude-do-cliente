import type { LoteWhatsapp } from '@saude/contracts';
import { describe, expect, it } from 'vitest';
import { mapearWhatsapp } from './mapeamento';

const lote: LoteWhatsapp = {
  lote_id: 'grok-teste',
  sugestoes: [],
  conversas: [
    {
      conversa_id: '120363000000000001@g.us',
      tipo: 'grupo',
      participantes: [
        { telefone: '+5511999990001', lado: 'cliente' },
        { telefone: '+5511999990099', lado: 'suporte' },
      ],
      atendimentos: [
        {
          atendimento_ref: 'g1#1',
          motivo: 'repasse',
          status: 'aberto',
          mensagens: [
            { msg_id: 'A', telefone: '+5511999990001', enviada_em: '2026-11-30T17:42:10-03:00' },
            { msg_id: 'B', telefone: '+5511988887777', enviada_em: '2026-11-30T17:45:00-03:00' }, // número novo
            { msg_id: 'C', telefone: '+5511999990099', enviada_em: '2026-11-30T19:52:40-03:00' },
          ],
        },
        {
          atendimento_ref: 'g1#2',
          motivo: 'inexistente',
          status: 'aberto',
          mensagens: [{ msg_id: 'D', telefone: '+5511999990001', enviada_em: '2026-11-30T20:00:00-03:00' }],
        },
      ],
    },
  ],
};

describe('mapearWhatsapp', () => {
  const r = mapearWhatsapp(
    lote,
    new Map([['+5511999990001', { usuario_id: 'usr_marcos', empresa_id: 'emp_alfapay' }]]),
    new Map([['120363000000000001@g.us', 'emp_alfapay']]),
    new Set(['repasse']),
    'America/Sao_Paulo',
  );

  it('rejeita atendimento com motivo fora da lista', () => {
    expect(r.rejeitados).toEqual([{ chave: 'g1#2', erro: 'motivo_desconhecido: inexistente' }]);
    expect(r.atendimentos.map((a) => a.atendimento_ref)).toEqual(['g1#1']);
  });

  it('número desconhecido no grupo conta para a empresa do grupo e vira "sem vínculo"', () => {
    const b = r.mensagens.find((m) => m.msg_id === 'B');
    expect(b).toMatchObject({ usuario_id: null, empresa_id: 'emp_alfapay', lado: 'cliente' });
    expect(r.telefonesSemVinculo).toEqual(['+5511988887777']);
  });

  it('mensagem do suporte não tem empresa nem usuário e não gera par de métrica', () => {
    expect(r.mensagens.find((m) => m.msg_id === 'C')).toMatchObject({
      lado: 'suporte',
      usuario_id: null,
      empresa_id: null,
    });
    expect(r.pares).toEqual([
      { empresa_id: 'emp_alfapay', usuario_id: 'usr_marcos', dia: '2026-11-30' },
      { empresa_id: 'emp_alfapay', usuario_id: '_sem_vinculo', dia: '2026-11-30' },
    ]);
  });
});
