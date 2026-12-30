import { type Banco, criarBanco, migrarParaUltima, suporte } from '@saude/db';
import { avaliarMassa, registrarStatusDsmm } from '@saude/ingestao';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** Integração com Postgres real (mesma regra do integracao.test.ts: só com DATABASE_URL_TESTE, banco descartável). */
const url = process.env.DATABASE_URL_TESTE;

describe.skipIf(!url)('modo Suporte no banco', () => {
  let db: Banco;
  beforeAll(async () => {
    db = criarBanco({ url: url as string, maxConexoes: 4 });
    const { error } = await migrarParaUltima(db);
    if (error) throw error;
  });
  beforeEach(async () => {
    await sql`TRUNCATE demandas, problemas_massa, avisos, conversas_espera, empresas, contas CASCADE`.execute(
      db,
    );
    await db
      .insertInto('empresas')
      .values(['a', 'b', 'c'].map((x) => ({ id: `emp_${x}`, nome: `Empresa ${x.toUpperCase()}` })))
      .execute();
  });
  afterAll(() => db?.destroy());

  const nova = (assunto: string, empresa: string | null, extra = {}) =>
    db.transaction().execute(async (trx) => {
      const d = await suporte.inserirDemanda(trx, {
        titulo: assunto,
        assunto,
        empresa_id: empresa,
        status: 'sem_dono',
        ...extra,
      });
      await avaliarMassa(trx, assunto);
      return d?.id as string;
    });
  const avisos = () =>
    db.selectFrom('avisos').select(['tipo', 'texto', 'demanda_id']).orderBy('id').execute();

  it('3 empresas avisa que pode ser; mais de 10 vira massa; um aviso para cada', async () => {
    for (const e of ['emp_a', 'emp_b', 'emp_c']) await nova('repasse', e);
    expect((await avisos()).map((a) => a.tipo)).toEqual(['massa_possivel']);
    for (let i = 0; i < 7; i++) await nova('repasse', 'emp_a');
    expect(await avisos()).toHaveLength(1);
    await nova('repasse', 'emp_a');
    expect((await avisos()).map((a) => a.tipo)).toEqual(['massa_possivel', 'massa']);
    const [p] = await suporte.listarMassa(db);
    expect(p?.nivel).toBe('massa');
    expect(p?.demandas).toHaveLength(11);
  });

  it('chegando tudo junto, cria um problema só', async () => {
    await Promise.all(['emp_a', 'emp_b', 'emp_c', 'emp_a', 'emp_b'].map((e) => nova('login', e)));
    const p = await suporte.listarMassa(db);
    expect(p).toHaveLength(1);
    expect(p[0]?.demandas).toHaveLength(5);
  });

  it('arquivado só volta quando passa do limite de novo; descartado não volta', async () => {
    for (const e of ['emp_a', 'emp_b', 'emp_c']) await nova('repasse', e);
    const [p] = await suporte.listarMassa(db);
    await suporte.atualizarMassa(db, p?.id as string, { status: 'arquivado', resolvido_em: new Date() });
    for (const e of ['emp_a', 'emp_b']) await nova('repasse', e);
    expect(await suporte.massaAberta(db, 'repasse')).toBeUndefined();
    expect((await suporte.listarMassa(db))[0]?.depois).toEqual({ demandas: 2, empresas: 2 });

    await nova('repasse', 'emp_c');
    expect(await suporte.massaAberta(db, 'repasse')).toMatchObject({ id: p?.id, voltas: 1 });
    expect((await avisos()).map((x) => x.tipo)).toEqual(['massa_possivel', 'massa_voltou']);

    await suporte.atualizarMassa(db, p?.id as string, { status: 'descartado', resolvido_em: new Date() });
    for (const e of ['emp_a', 'emp_b', 'emp_c']) await nova('repasse', e);
    expect(await suporte.massaAberta(db, 'repasse')).toBeUndefined();
  });

  it('arquivado vinculado conta no principal, aberto ou arquivado', async () => {
    for (const e of ['emp_a', 'emp_b', 'emp_c']) await nova('repasse', e);
    for (const e of ['emp_a', 'emp_b', 'emp_c']) await nova('extrato', e);
    const id = async (a: string) =>
      (await suporte.listarMassa(db)).find((p) => p.assunto === a)?.id as string;
    const [repasse, extrato] = [await id('repasse'), await id('extrato')];
    await suporte.atualizarMassa(db, extrato, {
      status: 'arquivado',
      resolvido_em: new Date(),
      vinculado_a: repasse,
    });

    // principal aberto: uma demanda só do assunto vinculado já entra nele
    const d = await nova('extrato', 'emp_a');
    expect((await suporte.demandaCrua(db, d))?.problema_id).toBe(repasse);
    expect(await suporte.massaAberta(db, 'extrato')).toBeUndefined();

    // principal arquivado: os dois assuntos somam para passar do limite, e quem volta é o principal
    await suporte.atualizarMassa(db, repasse, { status: 'arquivado', resolvido_em: new Date() });
    await nova('extrato', 'emp_a');
    await nova('repasse', 'emp_b');
    expect(await suporte.massaAberta(db, 'repasse')).toBeUndefined();
    await nova('extrato', 'emp_c');
    expect(await suporte.massaAberta(db, 'repasse')).toMatchObject({ id: repasse, voltas: 1 });
    expect(await suporte.massaAberta(db, 'extrato')).toBeUndefined();
  });

  it('DSMM concluída tira de Aguardando dev e avisa uma vez; reaberta volta', async () => {
    const id = await nova('erro', 'emp_a', { status: 'aguardando_dev', dsmm_chave: 'DSMM-1' });
    const ler = (status: string, categoria: string) =>
      registrarStatusDsmm(db, [{ chave: 'DSMM-1', status, categoria, resolucao: null }]);
    const agora = async () => (await suporte.demandaCrua(db, id))?.status;
    expect(await ler('Refinament', 'new')).toEqual({ mudaram: 1, avisos: 0 });
    await ler('Production Validation', 'indeterminate');
    expect(await agora()).toBe('aguardando_dev');
    await ler('Concluído', 'done');
    expect(await ler('Concluído', 'done')).toEqual({ mudaram: 0, avisos: 0 });
    expect(await agora()).toBe('sem_dono');
    const a = await avisos();
    expect(a.map((x) => x.tipo)).toEqual(['dsmm_validacao', 'dsmm_concluida']);
    expect(a[1]?.texto).toContain('Empresa A');
    await ler('Refinament', 'new');
    expect(await agora()).toBe('aguardando_dev');
  });

  it('DSMMs parecidas: pede palavras em comum, não uma qualquer', async () => {
    const t = (chave: string, resumo: string) => ({
      chave,
      resumo,
      area: 'dev' as const,
      prioridade: 'media' as const,
      status: 'aberto' as const,
      criado_em: new Date(),
    });
    await sql`TRUNCATE tickets CASCADE`.execute(db);
    await db
      .insertInto('tickets')
      .values([
        t('DSMM-1', 'Repasses atrasados na liquidação do domingo'),
        t('DSMM-2', 'Relatório de repasse sem logo'),
        t('DSMM-3', 'Tela de login'),
      ])
      .execute();
    const r = await suporte.dsmmsParecidas(db, "Repasse atrasado d'água & (teste) | !");
    expect(r.map((x) => x.chave)).toEqual(['DSMM-1']);
    expect(await suporte.dsmmsParecidas(db, 'de a o')).toEqual([]);
  });
});
