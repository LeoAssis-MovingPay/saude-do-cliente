import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { NovaInteracao, NovaNota, NovoAtrito, NovoElogio } from '@saude/contracts';
import { type Banco, SEM_VINCULO, lancamentos } from '@saude/db';
import { diaLocal } from '@saude/score-engine';
import { CONFIG, type Config } from '../../config/config';
import { EfeitosService } from '../../infra/efeitos.service';
import { BANCO } from '../../infra/infra.module';

/**
 * Lançamento manual: atrito, interação, nota e elogio/feedback.
 * Tudo entra já aprovado, com origem "manual" e o nome de quem lançou.
 * Com usuário, o lançamento é dele e conta também na empresa em que ele está.
 */
@Injectable()
export class LancamentosService {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(CONFIG) private readonly config: Config,
    private readonly efeitos: EfeitosService,
  ) {}

  /** O usuário tem que ser da empresa informada: é ela que recebe o reflexo no score. */
  private async conferirUsuario(empresaId: string, usuarioId: string | null) {
    const empresa = await this.db
      .selectFrom('empresas')
      .select('id')
      .where('id', '=', empresaId)
      .executeTakeFirst();
    if (!empresa) throw new BadRequestException({ erro: 'empresa_nao_encontrada' });
    if (!usuarioId) return;
    const u = await this.db
      .selectFrom('usuarios')
      .select('empresa_id')
      .where('id', '=', usuarioId)
      .executeTakeFirst();
    if (!u) throw new BadRequestException({ erro: 'usuario_nao_encontrado' });
    if (u.empresa_id !== empresaId) throw new BadRequestException({ erro: 'usuario_de_outra_empresa' });
  }

  private saude(empresaId: string, usuarioId: string | null) {
    return this.efeitos.aplicar({
      pares: [],
      saude: { empresas: [empresaId], usuarios: usuarioId ? [usuarioId] : [] },
    });
  }

  async atrito(a: NovoAtrito, token: string) {
    await this.conferirUsuario(a.empresa_id, a.usuario_id);
    const r = await this.db
      .insertInto('atritos')
      .values({
        empresa_id: a.empresa_id,
        usuario_id: a.usuario_id,
        tipo: a.tipo,
        gravidade: a.gravidade,
        titulo: a.titulo,
        descricao: a.descricao ?? null,
        referencia: a.referencia ?? null,
        ocorrido_em: a.ocorrido_em,
        origem: 'manual',
        criado_por: a.por || token,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.saude(a.empresa_id, a.usuario_id);
    return r;
  }

  /** Entra como atendimento (canal ≠ whatsapp): conta no volume de atendimentos, motivo e 1ª resposta. */
  async interacao(i: NovaInteracao, token: string) {
    await this.conferirUsuario(i.empresa_id, i.usuario_id);
    const motivo = await this.db
      .selectFrom('motivos')
      .select('codigo')
      .where('codigo', '=', i.motivo)
      .executeTakeFirst();
    if (!motivo) throw new BadRequestException({ erro: 'motivo_desconhecido' });
    const ref = `manual:${randomUUID()}`;
    const recebido = new Date(i.recebido_em);
    const respondido = i.respondido_em ? new Date(i.respondido_em) : null;
    await this.db
      .insertInto('atendimentos')
      .values({
        atendimento_ref: ref,
        conversa_id: ref,
        empresa_id: i.empresa_id,
        usuario_id: i.usuario_id,
        motivo: i.motivo,
        motivo_confianca: 1,
        motivo_origem: 'manual',
        resumo: i.resumo ?? null,
        status: 'resolvido',
        inicio_em: recebido,
        primeira_resposta_em: respondido,
        primeira_resposta_seg: respondido
          ? Math.round((respondido.getTime() - recebido.getTime()) / 1000)
          : null,
        canal: i.canal,
        criado_por: i.por || token,
      })
      .execute();
    await this.efeitos.aplicar({
      pares: [
        {
          empresa_id: i.empresa_id,
          usuario_id: i.usuario_id ?? SEM_VINCULO,
          dia: diaLocal(recebido, this.config.FUSO),
        },
      ],
      saude: { empresas: [i.empresa_id], usuarios: i.usuario_id ? [i.usuario_id] : [] },
    });
    return { id: ref };
  }

  async nota(n: NovaNota, token: string) {
    await this.conferirUsuario(n.empresa_id, n.usuario_id);
    return this.db
      .insertInto('notas')
      .values({ empresa_id: n.empresa_id, usuario_id: n.usuario_id, texto: n.texto, autor: n.por || token })
      .returning('id')
      .executeTakeFirstOrThrow();
  }

  async elogio(e: NovoElogio, token: string) {
    await this.conferirUsuario(e.empresa_id, e.usuario_id);
    const r = await this.db
      .insertInto('elogios')
      .values({
        empresa_id: e.empresa_id,
        usuario_id: e.usuario_id,
        tipo: e.tipo,
        canal: e.canal ?? null,
        texto: e.texto,
        ocorrido_em: e.ocorrido_em,
        criado_por: e.por || token,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    // feedback não mexe no score; elogio sim
    if (e.tipo === 'elogio') await this.saude(e.empresa_id, e.usuario_id);
    return r;
  }

  /**
   * Desfaz um lançamento manual: apaga e recalcula o que ele afetava.
   * Só o que foi lançado à mão (atrito do Grok não sai por aqui: resolve-se na empresa).
   */
  async excluir(tipo: 'atrito' | 'interacao' | 'nota' | 'elogio', id: string) {
    if (tipo === 'atrito') {
      const r = await this.db
        .deleteFrom('atritos')
        .where('id', '=', id)
        .where('origem', '=', 'manual')
        .returning(['empresa_id', 'usuario_id'])
        .executeTakeFirst();
      if (!r) throw new NotFoundException({ erro: 'lancamento_nao_encontrado' });
      await this.saude(r.empresa_id, r.usuario_id);
    } else if (tipo === 'interacao') {
      if (!id.startsWith('manual:')) throw new BadRequestException({ erro: 'so_interacao_manual' });
      const r = await this.db
        .deleteFrom('atendimentos')
        .where('atendimento_ref', '=', id)
        .returning(['empresa_id', 'usuario_id', 'inicio_em'])
        .executeTakeFirst();
      if (!r?.empresa_id) throw new NotFoundException({ erro: 'lancamento_nao_encontrado' });
      await this.efeitos.aplicar({
        pares: r.inicio_em
          ? [
              {
                empresa_id: r.empresa_id,
                usuario_id: r.usuario_id ?? SEM_VINCULO,
                dia: diaLocal(new Date(r.inicio_em), this.config.FUSO),
              },
            ]
          : [],
        saude: { empresas: [r.empresa_id], usuarios: r.usuario_id ? [r.usuario_id] : [] },
      });
    } else if (tipo === 'nota') {
      const r = await this.db.deleteFrom('notas').where('id', '=', id).executeTakeFirst();
      if (!Number(r.numDeletedRows)) throw new NotFoundException({ erro: 'lancamento_nao_encontrado' });
    } else {
      const r = await this.db
        .deleteFrom('elogios')
        .where('id', '=', id)
        .returning(['empresa_id', 'usuario_id', 'tipo'])
        .executeTakeFirst();
      if (!r) throw new NotFoundException({ erro: 'lancamento_nao_encontrado' });
      if (r.tipo === 'elogio') await this.saude(r.empresa_id, r.usuario_id);
    }
    return { ok: true };
  }

  recentes(f: { empresa_id?: string; usuario_id?: string; limite?: number }) {
    return lancamentos.listarRecentes(this.db, f);
  }
}
