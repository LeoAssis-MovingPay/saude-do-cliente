import { type Banco, SEM_VINCULO, criarBanco, metricas, migrarParaUltima, saude, tickets } from '@saude/db';
import { revincularMensagens } from '@saude/ingestao';
import { CONFIG_PADRAO } from '@saude/score-engine';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recalcularSaude } from './jobs/recalcular-saude';

/**
 * Teste de integração com Postgres real. Roda só com DATABASE_URL_TESTE definida
 * (use um banco descartável: o teste apaga os dados).
 *   DATABASE_URL_TESTE=postgres://saude:saude@localhost:5432/saude_teste pnpm --filter @saude/worker test
 */
const url = process.env.DATABASE_URL_TESTE;
const FUSO = 'America/Sao_Paulo';
const ref = new Date('2026-12-01T11:00:00-03:00');

describe.skipIf(!url)('cálculo de saúde no banco', () => {
  let db: Banco;

  beforeAll(async () => {
    db = criarBanco({ url: url as string, maxConexoes: 2 });
    const { error } = await migrarParaUltima(db);
    if (error) throw error;
    await sql`TRUNCATE empresas, usuarios, grupos, motivos, tickets, atritos, ajustes_manuais, metricas_diarias,
      saude_snapshots, saude_atual, sugestoes, atendimentos, mensagens, acoes, ticket_vinculos, ticket_empresas CASCADE`.execute(
      db,
    );
    await db
      .insertInto('motivos')
      .values([{ codigo: 'repasse', descricao: 'Repasse' }])
      .execute();
    await db
      .insertInto('empresas')
      .values([
        { id: 'emp_alfa', nome: 'Alfa Pay' },
        { id: 'emp_delta', nome: 'Delta Card' },
      ])
      .execute();

    // Alfa: 240 interações na janela, base 280 em 12 semanas (= 100 por 30 dias) → 2,4×
    // 1ª resposta Alfa 72 min; Delta 4 min → média geral 38 min
    await db
      .insertInto('metricas_diarias')
      .values([
        {
          empresa_id: 'emp_alfa',
          usuario_id: '_sem_vinculo',
          dia: '2026-11-25',
          mensagens_cliente: 240,
          soma_primeira_resposta_seg: 4320 * 10,
          n_primeira_resposta: 10,
          motivos: JSON.stringify({ repasse: 8 }),
        },
        {
          empresa_id: 'emp_alfa',
          usuario_id: '_sem_vinculo',
          dia: '2026-10-01',
          mensagens_cliente: 280,
          motivos: '{}',
        },
        {
          empresa_id: 'emp_delta',
          usuario_id: '_sem_vinculo',
          dia: '2026-11-25',
          mensagens_cliente: 5,
          soma_primeira_resposta_seg: 240 * 10,
          n_primeira_resposta: 10,
          motivos: '{}',
        },
      ])
      .execute();

    const t = (
      chave: string,
      prioridade: 'critica' | 'media',
      reaberturas: number,
      extra: { area?: 'suporte' | 'dev'; natureza?: 'suporte' | 'bug'; empresa_id?: string | null } = {},
    ) => ({
      chave,
      empresa_id: 'emp_alfa',
      usuario_id: null,
      resumo: null,
      prioridade,
      status: 'aberto' as const,
      criado_em: '2026-11-20T10:00:00-03:00',
      primeira_resposta_em: null,
      resolvido_em: null,
      reaberturas,
      motivo: null,
      atualizado_em: '2026-11-28T10:00:00-03:00',
      ...extra,
    });
    // SUP-1 espera o bug DSMM-1432 (quem pesa é o DSMM); SUP-2 e SUP-3 em andamento há 11 dias
    await db
      .insertInto('tickets')
      .values([
        t('SUP-1', 'critica', 1),
        t('SUP-2', 'critica', 0),
        t('SUP-3', 'media', 2),
        t('DSMM-1432', 'critica', 0, { area: 'dev', natureza: 'bug', empresa_id: null }),
      ])
      .execute();
    await db
      .insertInto('ticket_vinculos')
      .values({ de: 'SUP-1', para: 'DSMM-1432', tipo: 'relates to' })
      .execute();
    await tickets.recalcularTicketEmpresas(db);

    await db
      .insertInto('atritos')
      .values({
        empresa_id: 'emp_alfa',
        tipo: 'operacional',
        gravidade: 'alta',
        titulo: 'Repasse atrasado',
        ocorrido_em: '2026-11-19T11:00:00-03:00',
        origem: 'manual',
        criado_por: 'teste',
      })
      .execute();
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('Alfa Pay sai com 41, em Risco: SUP x DSMM separados, com contexto para a ação sugerida', async () => {
    await recalcularSaude(db, 'empresa', ['emp_alfa', 'emp_delta'], ref, CONFIG_PADRAO, FUSO);
    const atual = await saude.lerSaudeAtual(db, 'empresa', ['emp_alfa', 'emp_delta']);
    const alfa = atual.get('emp_alfa');
    // 1 SUP Altíssima (8) + 2 SUPs parados (4) + volume (12) + atrito (11) + 3 reaberturas (9)
    // + 1ª resposta WhatsApp (7) + bug DSMM Altíssima herdado pelo vínculo (8) = 59 → 41
    expect(
      Object.fromEntries(
        (alfa?.componentes as { regra: string; pontos: number }[]).map((c) => [c.regra, c.pontos]),
      ),
    ).toEqual({
      tickets_abertos: 8,
      sup_parado: 4,
      volume: 12,
      atritos: 11,
      reaberturas: 9,
      primeira_resposta: 7,
      dsmm: 8,
    });
    expect(alfa?.score).toBe(41);
    expect(alfa?.faixa).toBe('risco');
    expect(alfa?.contexto).toMatchObject({
      temCriticoAberto: true,
      temAtritoAltoAtivo: true,
      motivoPrincipal: 'repasse',
    });
    expect(atual.get('emp_delta')?.score).toBe(100);
  });

  it('detecta mudança de faixa no recálculo seguinte', async () => {
    await db.updateTable('atritos').set({ resolvido_em: new Date() }).execute();
    await db.updateTable('tickets').set({ status: 'resolvido' }).execute();
    const depois = new Date(ref.getTime() + 3600_000);
    await recalcularSaude(db, 'empresa', ['emp_alfa'], depois, CONFIG_PADRAO, FUSO);
    const mudancas = await saude.mudancasDeFaixa(db, ref);
    expect(mudancas.find((m) => m.entidade_id === 'emp_alfa')).toMatchObject({ faixa_anterior: 'risco' });
  });

  it('mensagem que sai de _sem_vinculo para um usuário não conta em dobro na empresa', async () => {
    await db.insertInto('empresas').values({ id: 'emp_beta', nome: 'Beta Pagamentos' }).execute();
    const tel = '+5511988887777';
    const dia = '2026-11-26';
    await db
      .insertInto('atendimentos')
      .values({
        atendimento_ref: 'grupo-beta#1',
        conversa_id: 'grupo-beta@g.us',
        empresa_id: 'emp_beta',
        motivo: 'repasse',
        status: 'aberto',
        inicio_em: '2026-11-26T10:00:00-03:00',
      })
      .execute();
    await db
      .insertInto('mensagens')
      .values(
        ['m1', 'm2'].map((id, i) => ({
          msg_id: id,
          enviada_em: `2026-11-26T10:0${i}:00-03:00`,
          conversa_id: 'grupo-beta@g.us',
          atendimento_ref: 'grupo-beta#1',
          telefone: tel,
          lado: 'cliente' as const,
          usuario_id: null,
          empresa_id: 'emp_beta',
        })),
      )
      .execute();
    await metricas.recalcularMetricasDiarias(
      db,
      [{ empresa_id: 'emp_beta', usuario_id: SEM_VINCULO, dia }],
      FUSO,
    );

    // o número é cadastrado: as mensagens passam para o usuário
    await db
      .insertInto('usuarios')
      .values({ id: 'usr_beta', empresa_id: 'emp_beta', nome: 'Ana', telefone: tel })
      .execute();
    const efeitos = await revincularMensagens(db, [tel], FUSO);
    expect(efeitos.pares).toEqual(
      expect.arrayContaining([
        { empresa_id: 'emp_beta', usuario_id: SEM_VINCULO, dia },
        { empresa_id: 'emp_beta', usuario_id: 'usr_beta', dia },
      ]),
    );
    await metricas.recalcularMetricasDiarias(db, efeitos.pares, FUSO);

    const linhas = await db
      .selectFrom('metricas_diarias')
      .select(['usuario_id', 'mensagens_cliente', 'atendimentos'])
      .where('empresa_id', '=', 'emp_beta')
      .where('dia', '=', dia)
      .execute();
    const por = Object.fromEntries(linhas.map((l) => [l.usuario_id, l]));
    expect(por[SEM_VINCULO]).toMatchObject({ mensagens_cliente: 0, atendimentos: 0 });
    expect(por.usr_beta).toMatchObject({ mensagens_cliente: 2, atendimentos: 1 });
    expect(linhas.reduce((t, l) => t + l.mensagens_cliente, 0)).toBe(2);
  });
});
