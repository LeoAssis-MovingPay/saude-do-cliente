import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { JobRecalcularSaude, Sugestao } from '@saude/contracts';
import { type Banco, sugestoes, vinculos } from '@saude/db';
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
    descricao: z.string().optional(),
    gravidade: z.enum(['baixa', 'media', 'alta']).optional(),
    titulo: z.string().optional(),
  })
  .default({});
export type DadosAprovacao = z.infer<typeof DadosAprovacao>;

@Injectable()
export class SugestoesService {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue<JobRecalcularSaude>,
  ) {}

  async registrar(itens: Sugestao[], mapaTel?: Map<string, { empresa_id: string }>) {
    const tels = itens.flatMap((s) => (s.tipo === 'atrito' ? s.telefones : []));
    const mapa = mapaTel?.size ? mapaTel : await vinculos.resolverTelefones(this.db, tels);
    const jids = itens.flatMap((s) => (s.tipo === 'vinculo' && s.grupo_jid ? [s.grupo_jid] : []));
    const grupos = await vinculos.resolverGrupos(this.db, jids);

    return sugestoes.inserirSugestoes(
      this.db,
      itens.map((s) => {
        let empresa: string | null = null;
        if (s.tipo === 'atrito')
          empresa = s.empresa_id ?? s.telefones.map((t) => mapa.get(t)?.empresa_id).find(Boolean) ?? null;
        if (s.tipo === 'vinculo' && s.grupo_jid) empresa = grupos.get(s.grupo_jid) ?? null;
        return {
          chave: s.chave,
          tipo: s.tipo,
          empresa_id: empresa,
          confianca: s.confianca ?? null,
          payload: s,
        };
      }),
    );
  }

  listar(tipo?: string) {
    return sugestoes.listarPendentes(this.db, 200, tipo);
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
        const usuario = tel
          ? await trx.selectFrom('usuarios').select('id').where('telefone', '=', tel).executeTakeFirst()
          : undefined;
        await trx
          .insertInto('atritos')
          .values({
            empresa_id: empresa,
            usuario_id: usuario?.id ?? null,
            tipo: 'sugerido_grok',
            gravidade: dados.gravidade ?? p.gravidade,
            titulo: dados.titulo ?? p.titulo,
            descricao: p.evidencia.trecho,
            referencia: p.evidencia.conversa_id ?? null,
            ocorrido_em: s.criada_em,
            origem: 'grok',
            sugestao_id: s.id,
            criado_por: por,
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
