import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Gravidade, type JobRecalcularSaude, type Sugestao } from '@saude/contracts';
import { type Banco, sugestoes } from '@saude/db';
import { registrarSugestoes } from '@saude/ingestao';
import type { Queue } from 'bullmq';
import { z } from 'zod';
import { BANCO, FILA_SAUDE } from '../../infra/infra.module';

/** Dados que a pessoa completa ao aprovar (o Grok só sugere). */
export const DadosAprovacao = z
  .object({
    empresa_id: z.string().optional(),
    nome: z.string().min(2).optional(),
    area: z.string().optional(),
    codigo: z
      .string()
      .regex(/^[a-z][a-z0-9_]{1,39}$/)
      .optional(),
    descricao: z.string().max(2000).optional(),
    gravidade: Gravidade.optional(),
    titulo: z.string().min(3).max(140).optional(),
    /** Atrito: o que a pessoa editou antes de aprovar. */
    usuario_id: z.string().nullable().optional(),
    tipo_atrito: z.string().min(2).max(40).optional(),
    motivo: z.string().optional(),
    ocorrido_em: z.string().datetime({ offset: true }).optional(),
    /** Elogio: a pessoa pode trocar elogio por feedback (e vice-versa) antes de aprovar. */
    subtipo: z.enum(['elogio', 'feedback']).optional(),
  })
  .default({});
export type DadosAprovacao = z.infer<typeof DadosAprovacao>;

/** GET /sugestoes: pendentes (padrão) ou o histórico de aprovadas/rejeitadas. */
export const FiltroSugestoes = z.object({
  status: z.enum(['pendente', 'aprovada', 'rejeitada']).default('pendente'),
  tipo: z.enum(['atrito', 'vinculo', 'motivo', 'elogio']).optional(),
  busca: z.string().trim().max(100).optional(),
  /** Histórico: decidida_em do último item da página anterior. */
  antes: z.string().datetime({ offset: true }).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(200),
});
export type FiltroSugestoes = z.infer<typeof FiltroSugestoes>;

@Injectable()
export class SugestoesService {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue<JobRecalcularSaude>,
  ) {}

  registrar(itens: Sugestao[], mapaTel?: Map<string, { empresa_id: string }>) {
    return registrarSugestoes(this.db, itens, mapaTel);
  }

  listar(f: FiltroSugestoes) {
    return sugestoes.listarSugestoes(this.db, f);
  }

  async contagem() {
    const linhas = await sugestoes.contarPorStatus(this.db);
    const r: Record<string, Record<string, number>> = { pendente: {}, aprovada: {}, rejeitada: {} };
    for (const l of linhas) {
      r[l.status] ??= {};
      (r[l.status] as Record<string, number>)[l.tipo] = l.n;
    }
    return r;
  }

  async aprovar(id: string, por: string, dados: DadosAprovacao) {
    const s = await sugestoes.obterSugestao(this.db, id);
    if (!s) throw new NotFoundException({ erro: 'sugestao_nao_encontrada' });
    if (s.status !== 'pendente')
      throw new BadRequestException({ erro: 'sugestao_ja_decidida', status: s.status });
    const p = s.payload as Sugestao;

    await this.db.transaction().execute(async (trx) => {
      if (p.tipo === 'atrito') {
        const empresa = dados.empresa_id ?? s.empresa_id;
        if (!empresa) throw new BadRequestException({ erro: 'informe_empresa_id' });
        const tel = p.telefones[0];
        // usuário escolhido na tela (null = empresa toda); sem escolha, o do telefone da evidência
        const usuario =
          dados.usuario_id !== undefined
            ? dados.usuario_id
              ? await trx
                  .selectFrom('usuarios')
                  .select('id')
                  .where('id', '=', dados.usuario_id)
                  .where('empresa_id', '=', empresa)
                  .executeTakeFirst()
              : undefined
            : tel
              ? await trx
                  .selectFrom('usuarios')
                  .select('id')
                  .where('telefone', '=', tel)
                  .where('empresa_id', '=', empresa)
                  .executeTakeFirst()
              : undefined;
        if (dados.usuario_id && !usuario) throw new BadRequestException({ erro: 'usuario_de_outra_empresa' });
        const motivo = dados.motivo ?? p.motivo;
        if (
          motivo &&
          !(await trx.selectFrom('motivos').select('codigo').where('codigo', '=', motivo).executeTakeFirst())
        )
          throw new BadRequestException({ erro: 'motivo_desconhecido', motivo });
        await trx
          .insertInto('atritos')
          .values({
            empresa_id: empresa,
            usuario_id: usuario?.id ?? null,
            tipo: dados.tipo_atrito ?? p.tipo_atrito ?? 'sugerido_grok',
            gravidade: dados.gravidade ?? p.gravidade,
            motivo: motivo || null,
            titulo: dados.titulo ?? p.titulo,
            descricao: dados.descricao ?? p.descricao ?? p.evidencia.trecho,
            referencia: p.evidencia.conversa_id ?? null,
            // data do ocorrido: a da tela, senão a que o Grok mandou, senão quando a sugestão chegou
            ocorrido_em: dados.ocorrido_em ?? p.ocorrido_em ?? s.criada_em,
            origem: 'grok',
            sugestao_id: s.id,
            criado_por: por,
          })
          .execute();
        await this.filaSaude.add('recalcular', {
          empresas: [empresa],
          usuarios: usuario ? [usuario.id] : [],
        });
      } else if (p.tipo === 'elogio') {
        const empresa = dados.empresa_id ?? s.empresa_id;
        if (!empresa) throw new BadRequestException({ erro: 'informe_empresa_id' });
        const tel = p.telefones[0];
        const usuario =
          dados.usuario_id !== undefined
            ? dados.usuario_id
              ? await trx
                  .selectFrom('usuarios')
                  .select('id')
                  .where('id', '=', dados.usuario_id)
                  .where('empresa_id', '=', empresa)
                  .executeTakeFirst()
              : undefined
            : tel
              ? await trx
                  .selectFrom('usuarios')
                  .select('id')
                  .where('telefone', '=', tel)
                  .where('empresa_id', '=', empresa)
                  .executeTakeFirst()
              : undefined;
        if (dados.usuario_id && !usuario) throw new BadRequestException({ erro: 'usuario_de_outra_empresa' });
        await trx
          .insertInto('elogios')
          .values({
            empresa_id: empresa,
            usuario_id: usuario?.id ?? null,
            tipo: dados.subtipo ?? p.subtipo,
            canal: 'whatsapp',
            texto: dados.descricao ?? p.texto,
            ocorrido_em: dados.ocorrido_em ?? p.ocorrido_em ?? s.criada_em,
            origem: 'grok',
            criado_por: por,
            sugestao_id: s.id,
          })
          .execute();
        await this.filaSaude.add('recalcular', {
          empresas: [empresa],
          usuarios: usuario ? [usuario.id] : [],
        });
      } else if (p.tipo === 'vinculo') {
        const empresa = dados.empresa_id ?? s.empresa_id;
        const nome = dados.nome ?? p.nome_sugerido;
        if (!empresa || !nome) throw new BadRequestException({ erro: 'informe_empresa_id_e_nome' });
        await trx
          .insertInto('usuarios')
          .values({
            empresa_id: empresa,
            nome,
            area: dados.area ?? p.area_sugerida ?? null,
            telefone: p.telefone,
          })
          .execute();
      } else {
        const codigo = dados.codigo;
        if (!codigo) throw new BadRequestException({ erro: 'informe_codigo_do_motivo' });
        await trx
          .insertInto('motivos')
          .values({ codigo, descricao: dados.descricao ?? p.descricao })
          .onConflict((oc) => oc.column('codigo').doNothing())
          .execute();
      }
      await trx
        .updateTable('sugestoes')
        .set({ status: 'aprovada', decidida_em: new Date(), decidida_por: por })
        .where('id', '=', id)
        .execute();
    });
    return { ok: true };
  }

  async rejeitar(id: string, por: string) {
    const ok = await sugestoes.decidirSugestao(this.db, id, 'rejeitada', por);
    if (!ok) throw new BadRequestException({ erro: 'sugestao_inexistente_ou_ja_decidida' });
    return { ok: true };
  }
}
