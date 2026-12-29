import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { type JobRecalcularSaude, NovaNota, NovoAtrito } from '@saude/contracts';
import {
  type Banco,
  inicio,
  lancamentos,
  painel,
  usuario as repoUsuario,
  saude,
  sugestoes,
  tickets,
} from '@saude/db';
import { diaLocal, somarMeses, ultimoMesFechado } from '@saude/score-engine';
import type { Queue } from 'bullmq';
import { sql } from 'kysely';
import { z } from 'zod';
import { type Chamador, ChamadorAtual, Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { CONFIG, type Config } from '../../config/config';
import { BANCO, FILA_SAUDE } from '../../infra/infra.module';
import { LancamentosService } from '../lancamentos/lancamentos.service';
import { TpvService } from '../tpv/tpv.service';
import { UsoService } from '../uso/uso.service';
import { avaliarIntegracoes } from './integracoes';

const MarcarInternas = z.object({ ids: z.array(z.string()).min(1).max(500), interna: z.boolean() });
const OcultarEmpresas = z.object({
  ids: z.array(z.string()).min(1).max(500),
  oculta: z.boolean(),
  /** Por que ocultar (ex.: "Sem interação"). Só vale ao ocultar. */
  motivo: z.string().trim().max(120).optional(),
});
const NovoAjuste = z.object({
  empresa_id: z.string(),
  usuario_id: z.string().nullable().default(null),
  valor: z.number().int().min(-5).max(5),
  nota: z.string().min(3).max(500),
});
const FiltroUsuarios = z.object({
  busca: z.string().max(120).optional(),
  faixa: z
    .enum(['risco', 'atencao', 'saudavel', 'sem_dados'])
    .optional()
    .or(z.literal('').transform(() => undefined)),
  empresa_id: z
    .string()
    .optional()
    .or(z.literal('').transform(() => undefined)),
  time: z.string().max(120).optional(),
  situacao: z.enum(['ativos', 'inativos', 'todos']).default('ativos'),
  ordem: z.enum(['score', 'queda', 'nome', 'empresa', 'time']).default('score'),
  limite: z.coerce.number().int().min(1).max(200).default(50),
  pagina: z.coerce.number().int().min(1).default(1),
});

const FiltroInicio = z.object({
  dias: z.coerce
    .number()
    .int()
    .refine((d) => [7, 30, 90].includes(d), 'use 7, 30 ou 90')
    .default(7),
  periodo: z.enum(['4sem', '12sem', '6m', '12m']).default('12sem'),
});

const RelatorioSemanal = z.object({
  /** Segunda-feira da semana, YYYY-MM-DD. */
  semana: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  resumo: z.string().min(10).max(4000),
});

const vazio = z.literal('').transform(() => undefined);
const FiltroTickets = z.object({
  busca: z.string().max(120).optional(),
  area: z.enum(['suporte', 'dev']).optional().or(vazio),
  natureza: z.enum(['suporte', 'bug', 'pedido', 'outro']).optional().or(vazio),
  situacao: z.enum(['abertos', 'resolvidos', 'todos']).default('abertos'),
  empresa_id: z.string().optional().or(vazio),
  prioridade: z.enum(['critica', 'alta', 'media', 'baixa']).optional().or(vazio),
  vinculados: z
    .enum(['true', 'false', ''])
    .optional()
    .transform((v) => v === 'true'),
  ordem: z.enum(['recentes', 'antigos', 'impacto', 'prioridade']).default('recentes'),
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(200).default(50),
});

const Periodo = z.object({ dias: z.coerce.number().int().min(7).max(400).default(84) });

/** Endpoints que alimentam a tela do painel. */
@Controller('painel')
export class PainelController {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue<JobRecalcularSaude>,
    @Inject(CONFIG) private readonly config: Config,
    private readonly lancamentos: LancamentosService,
    private readonly tpv: TpvService,
    private readonly uso: UsoService,
  ) {}

  @Get('visao-geral')
  @Escopos('painel:read')
  async visaoGeral() {
    const [faixas, pendentes, entrada, lotes] = await Promise.all([
      this.db
        .selectFrom('saude_atual')
        .select([
          'faixa',
          sql<number>`count(*)::int`.as('n'),
          sql<number>`round(avg(score))::int`.as('media'),
        ])
        .where('entidade_tipo', '=', 'empresa')
        .where(
          'entidade_id',
          'not in',
          this.db
            .selectFrom('empresas')
            .select('id')
            .where((eb) => eb.or([eb('oculta', '=', true), eb('interna', '=', true)])),
        )
        .groupBy('faixa')
        .execute(),
      sugestoes.contarPendentes(this.db),
      this.db
        .selectFrom('pendencias_cadastro')
        .select(sql<number>`count(*)::int`.as('n'))
        .where('status', '=', 'aberta')
        .executeTakeFirst(),
      this.db
        .selectFrom('lotes_ingestao')
        .select(['fonte', sql<Date>`max(recebido_em)`.as('em')])
        .groupBy('fonte')
        .execute(),
    ]);
    return {
      faixas,
      sugestoes_pendentes: pendentes,
      pendencias_entrada: entrada?.n ?? 0,
      ultimo_lote: Object.fromEntries(lotes.map((l) => [l.fonte, l.em])),
    };
  }

  /** Tela inicial: indicadores, evolução, distribuição, motivos, volume, piores empresas e destaques. */
  @Get('inicio')
  @Escopos('painel:read')
  async inicio(@Query(new ZodPipe(FiltroInicio)) f: z.infer<typeof FiltroInicio>) {
    const [indicadores, evolucao, mudancas, motivos, volume, atencao, destaques, resumo] = await Promise.all([
      inicio.indicadores(this.db, f.dias),
      inicio.evolucao(this.db, f.periodo),
      inicio.mudancasDeFaixa(this.db, f.dias),
      inicio.motivosRecorrentes(this.db, f.dias),
      inicio.quemMaisAcionou(this.db, f.dias),
      inicio.precisamDeAtencao(this.db, f.dias, 30),
      inicio.destaques(this.db, f.dias),
      inicio.ultimoResumo(this.db),
    ]);
    // prioridade: a mesma saúde pesa mais em quem movimenta mais no console
    const { porEmpresa } = await this.tpv.calcular(new Map(atencao.map((a) => [a.id, a.score])));
    const atencaoPorPrioridade = atencao
      .map((a) => ({ ...a, tpv: porEmpresa.get(a.id) ?? null }))
      .sort((a, b) => (b.tpv?.prioridade.valor ?? 0) - (a.tpv?.prioridade.valor ?? 0) || a.score - b.score)
      .slice(0, 5);
    return {
      indicadores,
      evolucao,
      mudancas,
      motivos,
      volume,
      atencao: atencaoPorPrioridade,
      destaques,
      resumo,
    };
  }

  /** O Grok grava o resumo da semana (texto curto); a tela inicial mostra o último. */
  @Post('relatorio-semanal')
  @Escopos('sugestoes:write')
  async relatorioSemanal(@Body(new ZodPipe(RelatorioSemanal)) r: z.infer<typeof RelatorioSemanal>) {
    await this.db
      .insertInto('relatorios_semanais')
      .values({ semana: r.semana, resumo: r.resumo })
      .onConflict((oc) => oc.column('semana').doUpdateSet({ resumo: r.resumo, gerado_em: sql`now()` }))
      .execute();
    return { ok: true };
  }

  /** SUP e DSMM com empresas afetadas e vínculos. */
  @Get('tickets')
  @Escopos('painel:read')
  async listarTickets(@Query(new ZodPipe(FiltroTickets)) f: z.infer<typeof FiltroTickets>) {
    return { ...(await tickets.listarTickets(this.db, f)), jira_url: this.config.JIRA_URL };
  }

  @Get('tickets/:chave')
  @Escopos('painel:read')
  async ticket(@Param('chave') chave: string) {
    const d = await tickets.detalheTicket(this.db, chave);
    if (!d) throw new NotFoundException({ erro: 'ticket_nao_encontrado' });
    return { ...d, jira_url: this.config.JIRA_URL };
  }

  @Get('empresas')
  @Escopos('painel:read')
  async empresas(
    @Query('busca') busca?: string,
    @Query('faixa') faixa?: string,
    @Query('ocultas') ocultas?: string,
    @Query('internas') internas?: string,
  ) {
    const lista = await painel.listarEmpresasComSaude(this.db, {
      busca,
      faixa,
      ocultas: ocultas === 'true',
      internas: internas === 'true',
      limite: 1000,
    });
    const { porEmpresa } = await this.tpv.calcular(new Map(lista.map((e) => [e.id, e.score])));
    return lista.map((e) => ({ ...e, tpv: porEmpresa.get(e.id) ?? null }));
  }

  @Get('usuarios')
  @Escopos('painel:read')
  usuarios(@Query(new ZodPipe(FiltroUsuarios)) f: z.infer<typeof FiltroUsuarios>) {
    return painel.listarUsuariosComSaude(this.db, f);
  }

  /** Luzes do rodapé: como está cada coisa que alimenta o painel. */
  @Get('integracoes')
  @Escopos('painel:read')
  async integracoes() {
    const d = await painel.dadosIntegracoes(this.db);
    const agora = new Date();
    const hoje = diaLocal(agora, this.config.FUSO);
    const mesFechado = ultimoMesFechado(new Date(`${hoje}T12:00:00Z`));
    return avaliarIntegracoes({
      agora,
      conexoes: d.conexoes,
      lotes: d.lotes,
      tpv: d.tpv,
      mesFechado,
      mesAnterior: somarMeses(mesFechado, -1),
      diaDoMes: Number(hoje.slice(8, 10)),
      ciclo: d.ciclo,
      syncAtivo: this.config.SYNC_ATIVO,
    });
  }

  /** Ocultar (ou mostrar de novo) empresas da lista e da visão geral. */
  @Post('empresas/ocultar')
  @HttpCode(200)
  @Escopos('painel:write')
  async ocultar(
    @Body(new ZodPipe(OcultarEmpresas)) o: z.infer<typeof OcultarEmpresas>,
    @ChamadorAtual() c: Chamador,
  ) {
    const r = await this.db
      .updateTable('empresas')
      .set(
        o.oculta
          ? { oculta: true, oculta_em: new Date(), oculta_por: c.nome, oculta_motivo: o.motivo || null }
          : { oculta: false, oculta_em: null, oculta_por: null, oculta_motivo: null },
      )
      .where('id', 'in', o.ids)
      .executeTakeFirst();
    return { alteradas: Number(r.numUpdatedRows) };
  }

  /**
   * Marcar (ou desmarcar) empresas como internas da MovingPay (teste, homologação, grupos internos).
   * Internas saem da lista principal, da visão geral e da prioridade; ficam na aba Internas.
   */
  @Post('empresas/interna')
  @HttpCode(200)
  @Escopos('painel:write')
  async marcarInternas(@Body(new ZodPipe(MarcarInternas)) o: z.infer<typeof MarcarInternas>) {
    const r = await this.db
      .updateTable('empresas')
      .set({ interna: o.interna, atualizado_em: new Date() })
      .where('id', 'in', o.ids)
      .executeTakeFirst();
    return { alteradas: Number(r.numUpdatedRows) };
  }

  @Get('empresas/:id')
  @Escopos('painel:read')
  async empresa(@Param('id') id: string, @Query(new ZodPipe(Periodo)) p: z.infer<typeof Periodo>) {
    const empresa = await painel.obterEmpresa(this.db, id);
    if (!empresa) throw new NotFoundException({ erro: 'empresa_nao_encontrada' });
    const desde = new Date(Date.now() - p.dias * 86_400_000);
    const [atual, usuarios, atritos, historico, serieTpv, indicadores, registradora] = await Promise.all([
      saude.lerSaudeAtual(this.db, 'empresa', [id]),
      painel.usuariosDaEmpresa(this.db, id),
      painel.atritosDaEmpresa(this.db, id),
      saude.historicoDiario(this.db, 'empresa', id, desde),
      this.tpv.serie(id),
      painel.indicadoresEmpresa(this.db, id),
      this.uso.registradoraDaEmpresa(id),
    ]);
    const s = atual.get(id) ?? null;
    // ranking e participação precisam da carteira toda: calcula com todas e pega esta
    const ativas = await this.db.selectFrom('empresas').select('id').where('ativo', '=', true).execute();
    const scores = new Map<string, number | null>(ativas.map((e) => [e.id, null]));
    scores.set(id, s?.score ?? null);
    const { porEmpresa, totalCarteira, empresasComTpv } = await this.tpv.calcular(scores);
    return {
      empresa,
      saude: s,
      usuarios,
      atritos,
      historico,
      indicadores,
      registradora,
      tpv: porEmpresa.get(id)
        ? { ...porEmpresa.get(id), serie: serieTpv, totalCarteira, empresasComTpv }
        : null,
    };
  }

  @Get('usuarios/:id')
  @Escopos('painel:read')
  async usuario(@Param('id') id: string, @Query(new ZodPipe(Periodo)) p: z.infer<typeof Periodo>) {
    const usuario = await painel.obterUsuario(this.db, id);
    if (!usuario) throw new NotFoundException({ erro: 'usuario_nao_encontrado' });
    const desde = new Date(Date.now() - p.dias * 86_400_000);
    const [atual, historico, indicadores, contatos, demandas, tickets, atritos, atendimentos, anotacoes] =
      await Promise.all([
        saude.lerSaudeAtual(this.db, 'usuario', [id]),
        saude.historicoDiario(this.db, 'usuario', id, desde),
        repoUsuario.indicadores(this.db, id, usuario.empresa_id),
        repoUsuario.contatos(this.db, id, usuario.empresa_id),
        repoUsuario.demandas(this.db, usuario),
        repoUsuario.tickets(this.db, id),
        repoUsuario.atritos(this.db, id),
        repoUsuario.atendimentos(this.db, id),
        lancamentos.listarRecentes(this.db, { usuario_id: id, limite: 50 }),
      ]);
    return {
      usuario,
      saude: atual.get(id) ?? null,
      historico,
      indicadores,
      ...contatos,
      demandas,
      tickets,
      atritos,
      atendimentos,
      // atrito já tem a própria aba
      anotacoes: anotacoes.filter((a) => a.tipo !== 'atrito'),
    };
  }

  /** Mesmo que POST /lancamentos/atritos (mantido para quem já chama aqui). */
  @Post('atritos')
  @Escopos('painel:write')
  criarAtrito(@Body(new ZodPipe(NovoAtrito)) a: NovoAtrito, @ChamadorAtual() c: Chamador) {
    return this.lancamentos.atrito(a, c.nome);
  }

  @Patch('atritos/:id/resolver')
  @Escopos('painel:write')
  async resolverAtrito(@Param('id') id: string) {
    const r = await this.db
      .updateTable('atritos')
      .set({ resolvido_em: new Date() })
      .where('id', '=', id)
      .returning(['empresa_id', 'usuario_id'])
      .executeTakeFirst();
    if (!r) throw new NotFoundException({ erro: 'atrito_nao_encontrado' });
    await this.recalcular(r.empresa_id, r.usuario_id);
    return { ok: true };
  }

  /** Mesmo que POST /lancamentos/notas. */
  @Post('notas')
  @Escopos('painel:write')
  criarNota(@Body(new ZodPipe(NovaNota)) n: NovaNota, @ChamadorAtual() c: Chamador) {
    return this.lancamentos.nota(n, c.nome);
  }

  @Post('ajustes')
  @Escopos('painel:write')
  async criarAjuste(
    @Body(new ZodPipe(NovoAjuste)) a: z.infer<typeof NovoAjuste>,
    @ChamadorAtual() c: Chamador,
  ) {
    const r = await this.db
      .insertInto('ajustes_manuais')
      .values({ ...a, criado_por: c.nome })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.recalcular(a.empresa_id, a.usuario_id);
    return r;
  }

  private recalcular(empresaId: string, usuarioId: string | null) {
    return this.filaSaude.add('recalcular', {
      empresas: [empresaId],
      usuarios: usuarioId ? [usuarioId] : [],
    });
  }
}
