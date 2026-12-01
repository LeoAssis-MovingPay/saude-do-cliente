import { Body, Controller, Get, Inject, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import type { JobRecalcularSaude } from '@saude/contracts';
import { type Banco, painel, saude, sugestoes } from '@saude/db';
import type { Queue } from 'bullmq';
import { sql } from 'kysely';
import { z } from 'zod';
import { type Chamador, ChamadorAtual, Escopos } from '../../comum/auth';
import { ZodPipe } from '../../comum/zod.pipe';
import { BANCO, FILA_SAUDE } from '../../infra/infra.module';

const NovoAtrito = z.object({
  empresa_id: z.string(),
  usuario_id: z.string().nullable().default(null),
  tipo: z.string().min(2),
  gravidade: z.enum(['baixa', 'media', 'alta']),
  titulo: z.string().min(3).max(140),
  descricao: z.string().max(2000).optional(),
  referencia: z.string().max(200).optional(),
  ocorrido_em: z.string().datetime({ offset: true }),
});

const NovaNota = z.object({
  empresa_id: z.string(),
  usuario_id: z.string().nullable().default(null),
  texto: z.string().min(1).max(4000),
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
    .enum(['risco', 'atencao', 'saudavel', 'sem_calculo'])
    .optional()
    .or(z.literal('').transform(() => undefined)),
  empresa_id: z
    .string()
    .optional()
    .or(z.literal('').transform(() => undefined)),
  situacao: z.enum(['ativos', 'inativos', 'todos']).default('ativos'),
  ordem: z.enum(['score', 'queda', 'nome', 'empresa']).default('score'),
  limite: z.coerce.number().int().min(1).max(200).default(50),
  pagina: z.coerce.number().int().min(1).default(1),
});

const Periodo = z.object({ dias: z.coerce.number().int().min(7).max(400).default(84) });

/** Endpoints que alimentam a tela do painel. */
@Controller('painel')
export class PainelController {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue<JobRecalcularSaude>,
  ) {}

  @Get('visao-geral')
  @Escopos('painel:read')
  async visaoGeral() {
    const [faixas, pendentes, entrada] = await Promise.all([
      this.db
        .selectFrom('saude_atual')
        .select([
          'faixa',
          sql<number>`count(*)::int`.as('n'),
          sql<number>`round(avg(score))::int`.as('media'),
        ])
        .where('entidade_tipo', '=', 'empresa')
        .groupBy('faixa')
        .execute(),
      sugestoes.contarPendentes(this.db),
      this.db
        .selectFrom('pendencias_cadastro')
        .select(sql<number>`count(*)::int`.as('n'))
        .where('status', '=', 'aberta')
        .executeTakeFirst(),
    ]);
    return { faixas, sugestoes_pendentes: pendentes, pendencias_entrada: entrada?.n ?? 0 };
  }

  @Get('empresas')
  @Escopos('painel:read')
  empresas(@Query('busca') busca?: string, @Query('faixa') faixa?: string) {
    return painel.listarEmpresasComSaude(this.db, { busca, faixa });
  }

  @Get('usuarios')
  @Escopos('painel:read')
  usuarios(@Query(new ZodPipe(FiltroUsuarios)) f: z.infer<typeof FiltroUsuarios>) {
    return painel.listarUsuariosComSaude(this.db, f);
  }

  @Get('empresas/:id')
  @Escopos('painel:read')
  async empresa(@Param('id') id: string, @Query(new ZodPipe(Periodo)) p: z.infer<typeof Periodo>) {
    const empresa = await painel.obterEmpresa(this.db, id);
    if (!empresa) throw new NotFoundException({ erro: 'empresa_nao_encontrada' });
    const desde = new Date(Date.now() - p.dias * 86_400_000);
    const [atual, usuarios, atritos, historico] = await Promise.all([
      saude.lerSaudeAtual(this.db, 'empresa', [id]),
      painel.usuariosDaEmpresa(this.db, id),
      painel.atritosDaEmpresa(this.db, id),
      saude.historicoDiario(this.db, 'empresa', id, desde),
    ]);
    return { empresa, saude: atual.get(id) ?? null, usuarios, atritos, historico };
  }

  @Get('usuarios/:id')
  @Escopos('painel:read')
  async usuario(@Param('id') id: string, @Query(new ZodPipe(Periodo)) p: z.infer<typeof Periodo>) {
    const usuario = await painel.obterUsuario(this.db, id);
    if (!usuario) throw new NotFoundException({ erro: 'usuario_nao_encontrado' });
    const desde = new Date(Date.now() - p.dias * 86_400_000);
    const [atual, historico] = await Promise.all([
      saude.lerSaudeAtual(this.db, 'usuario', [id]),
      saude.historicoDiario(this.db, 'usuario', id, desde),
    ]);
    return { usuario, saude: atual.get(id) ?? null, historico };
  }

  @Post('atritos')
  @Escopos('painel:write')
  async criarAtrito(
    @Body(new ZodPipe(NovoAtrito)) a: z.infer<typeof NovoAtrito>,
    @ChamadorAtual() c: Chamador,
  ) {
    const r = await this.db
      .insertInto('atritos')
      .values({
        ...a,
        descricao: a.descricao ?? null,
        referencia: a.referencia ?? null,
        origem: 'manual',
        criado_por: c.nome,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.recalcular(a.empresa_id, a.usuario_id);
    return r;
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

  @Post('notas')
  @Escopos('painel:write')
  criarNota(@Body(new ZodPipe(NovaNota)) n: z.infer<typeof NovaNota>, @ChamadorAtual() c: Chamador) {
    return this.db
      .insertInto('notas')
      .values({ ...n, autor: c.nome })
      .returning('id')
      .executeTakeFirstOrThrow();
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
