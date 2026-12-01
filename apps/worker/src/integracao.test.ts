import { type Banco, criarBanco, migrarParaUltima, saude } from '@saude/db';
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
      saude_snapshots, saude_atual, sugestoes, atendimentos, mensagens, acoes CASCADE`.execute(db);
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

    const t = (chave: string, prioridade: 'critica' | 'media', reaberturas: number, dsmm: string[] = []) => ({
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
      dsmm_vinculados: dsmm,
      motivo: null,
      atualizado_em: '2026-11-28T10:00:00-03:00',
    });
    await db
      .insertInto('tickets')
      .values([t('SUP-1', 'critica', 1, ['DSMM-1432']), t('SUP-2', 'critica', 0), t('SUP-3', 'media', 2)])
      .execute();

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

  it('Alfa Pay sai com 38, em Risco, com contexto para a ação sugerida', async () => {
    await recalcularSaude(db, 'empresa', ['emp_alfa', 'emp_delta'], ref, CONFIG_PADRAO, FUSO);
    const atual = await saude.lerSaudeAtual(db, 'empresa', ['emp_alfa', 'emp_delta']);
    const alfa = atual.get('emp_alfa');
    expect(alfa?.score).toBe(38);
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
});
