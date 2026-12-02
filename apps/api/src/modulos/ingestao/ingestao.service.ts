import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type JobRecalcularMetricas,
  type JobRecalcularSaude,
  type LoteJira,
  type LoteWhatsapp,
  type ResumoIngestao,
  type Sugestao,
} from '@saude/contracts';
import { type Banco, type ParMetrica, ingestao, tickets as ticketsRepo, vinculos } from '@saude/db';
import { calcularTemposAtendimento } from '@saude/score-engine';
import type { Queue } from 'bullmq';
import { sql } from 'kysely';
import { CONFIG, type Config } from '../../config/config';
import { BANCO, FILA_METRICAS, FILA_SAUDE } from '../../infra/infra.module';
import { SugestoesService } from '../sugestoes/sugestoes.service';
import { mapearJira, mapearWhatsapp, solicitanteDoTicket } from './mapeamento';

@Injectable()
export class IngestaoService {
  private readonly log = new Logger(IngestaoService.name);

  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(FILA_METRICAS) private readonly filaMetricas: Queue<JobRecalcularMetricas>,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue<JobRecalcularSaude>,
    private readonly sugestoes: SugestoesService,
  ) {}

  async ingerirWhatsapp(lote: LoteWhatsapp): Promise<ResumoIngestao> {
    const anterior = await ingestao.loteJaRecebido(this.db, lote.lote_id);
    if (anterior) return anterior as ResumoIngestao;

    const telefones = lote.conversas.flatMap((c) => [
      ...c.participantes.filter((p) => p.lado === 'cliente').map((p) => p.telefone),
      ...c.atendimentos.flatMap((a) => a.mensagens.map((m) => m.telefone)),
    ]);
    const jids = lote.conversas.filter((c) => c.tipo === 'grupo').map((c) => c.conversa_id);
    const [mapaTel, mapaGrupos, motivos] = await Promise.all([
      vinculos.resolverTelefones(this.db, telefones),
      vinculos.resolverGrupos(this.db, jids),
      vinculos.motivosAtivos(this.db),
    ]);

    const m = mapearWhatsapp(lote, mapaTel, mapaGrupos, motivos, this.config.FUSO);

    // grupos que o painel ainda não conhece ficam pendentes para alguém associar na tela de cadastro
    const gruposNovos = lote.conversas.filter((c) => c.tipo === 'grupo' && !mapaGrupos.has(c.conversa_id));
    if (gruposNovos.length) {
      await this.db
        .insertInto('grupos')
        .values(
          gruposNovos.map((c) => ({
            jid: c.conversa_id,
            nome: c.nome ?? null,
            empresa_id: null,
            chatwoot_conversation_id: c.chatwoot_conversation_id ?? null,
          })),
        )
        .onConflict((oc) => oc.column('jid').doNothing())
        .execute();
    }

    const novas = await this.db.transaction().execute(async (trx) => {
      await ingestao.upsertAtendimentos(trx, m.atendimentos);
      const n = await ingestao.inserirMensagens(trx, m.mensagens);

      // Recalcula a 1ª resposta com TODAS as mensagens conhecidas do atendimento (podem ter chegado em lotes anteriores).
      const refs = m.atendimentos.map((a) => a.atendimento_ref);
      const todas = await ingestao.mensagensDosAtendimentos(trx, refs);
      const porRef = new Map<string, typeof todas>();
      for (const x of todas) porRef.set(x.atendimento_ref, [...(porRef.get(x.atendimento_ref) ?? []), x]);
      const tempos = refs.map((ref) => {
        const msgs = porRef.get(ref) ?? [];
        const t = calcularTemposAtendimento(
          msgs.map((x) => ({
            msgId: x.msg_id,
            telefone: x.telefone,
            lado: x.lado,
            enviadaEm: new Date(x.enviada_em),
          })),
        );
        return {
          atendimento_ref: ref,
          usuario_id: t.telefoneQueEsperou ? (mapaTel.get(t.telefoneQueEsperou)?.usuario_id ?? null) : null,
          inicio_em: t.inicioEm,
          primeira_resposta_em: t.primeiraRespostaEm,
          primeira_resposta_seg: t.primeiraRespostaSeg,
          mensagens_cliente: t.mensagensCliente,
        };
      });
      await ingestao.atualizarTemposAtendimentos(trx, tempos);
      return n;
    });

    const sug = await this.registrarSugestoes(lote.sugestoes, mapaTel);
    await this.enfileirarMetricas(m.pares);

    const resumo: ResumoIngestao = {
      lote_id: lote.lote_id,
      aceitos: novas,
      duplicados: m.mensagens.length - novas,
      rejeitados: [...m.rejeitados, ...sug.rejeitadas],
      telefones_sem_vinculo: m.telefonesSemVinculo,
    };
    await ingestao.registrarLote(this.db, lote.lote_id, 'whatsapp', resumo);
    this.log.log(
      `lote ${lote.lote_id}: ${novas} novas, ${resumo.duplicados} duplicadas, ${m.pares.length} pares`,
    );
    return resumo;
  }

  /**
   * Lote do Jira (SUP e DSMM). Grava tickets e vínculos, recalcula quais empresas cada ticket afeta,
   * abre pendência para SUP sem empresa e recalcula métricas e saúde de quem foi tocado.
   * Com `simular`, devolve o resumo sem gravar nada.
   */
  async ingerirJira(lote: LoteJira) {
    if (!lote.simular) {
      const anterior = await ingestao.loteJaRecebido(this.db, lote.lote_id);
      if (anterior) return anterior as ResumoIngestao;
    }

    const [resolver, motivos] = await Promise.all([
      vinculos.criarResolvedorJira(this.db, lote.tickets.map(solicitanteDoTicket)),
      vinculos.motivosAtivos(this.db),
    ]);
    const m = mapearJira(lote, resolver, motivos, this.config.FUSO);
    const contar = (f: (t: (typeof m.tickets)[number]) => boolean) => m.tickets.filter(f).length;
    const detalhe = {
      sup: contar((t) => t.area === 'suporte'),
      dsmm: contar((t) => t.area === 'dev'),
      bugs: contar((t) => t.natureza === 'bug'),
      pedidos: contar((t) => t.natureza === 'pedido'),
      com_empresa: contar((t) => !!t.empresa_id),
      vinculos: m.vinculos.reduce((n, v) => n + v.vinculos.length, 0),
      sup_sem_empresa: m.supSemEmpresa.map((t) => t.chave),
    };

    if (lote.simular) {
      return {
        lote_id: lote.lote_id,
        simulado: true,
        aceitos: m.tickets.length,
        duplicados: 0,
        rejeitados: m.rejeitados,
        telefones_sem_vinculo: [],
        ...detalhe,
      };
    }

    const r = await this.db.transaction().execute(async (trx) => {
      const x = await ingestao.upsertTickets(trx, m.tickets);
      await ticketsRepo.gravarVinculos(trx, m.vinculos);
      return x;
    });
    await ticketsRepo.recalcularTicketEmpresas(this.db);
    const sug = await this.registrarSugestoes(lote.sugestoes, new Map());

    // SUP sem empresa: pendência na Entrada de clientes (idempotente por ref + motivo)
    for (const t of m.supSemEmpresa) {
      await this.db
        .insertInto('pendencias_cadastro')
        .values({
          tipo: 'ticket',
          ref: `jira:${t.chave}`,
          motivo: 'empresa_nao_encontrada',
          origem: 'jira',
          detalhe: JSON.stringify({
            texto: 'SUP sem empresa: o solicitante não bate com nenhum usuário nem organização',
            registro: {
              chave: t.chave,
              resumo: t.resumo,
              email: t.solicitante.email,
              organizacoes: t.organizacoes,
            },
          }),
        })
        .onConflict((oc) =>
          oc.columns(['ref', 'motivo']).doUpdateSet({
            detalhe: sql`excluded.detalhe`,
            ocorrencias: sql`pendencias_cadastro.ocorrencias + 1`,
            atualizado_em: new Date(),
          }),
        )
        .execute();
    }
    // o que agora tem empresa fecha a pendência
    const comEmpresa = m.tickets.filter((t) => t.empresa_id).map((t) => `jira:${t.chave}`);
    if (comEmpresa.length)
      await this.db
        .updateTable('pendencias_cadastro')
        .set({
          status: 'resolvida',
          resolucao: 'automatica',
          resolvida_por: 'jira',
          resolvida_em: new Date(),
        })
        .where('ref', 'in', comEmpresa)
        .where('status', '=', 'aberta')
        .execute();

    await this.enfileirarMetricas(m.pares);
    // tickets mudam o score mesmo sem mudar métricas diárias: recalcula quem é afetado pelos tickets do lote
    const afetadas = await this.db
      .selectFrom('ticket_empresas')
      .select('empresa_id')
      .distinct()
      .where(
        'chave',
        'in',
        m.tickets.map((t) => t.chave),
      )
      .execute();
    const empresas = [...new Set([...m.empresas, ...afetadas.map((a) => a.empresa_id)])];
    if (m.usuarios.length || empresas.length) {
      await this.filaSaude.add('recalcular', { usuarios: m.usuarios, empresas });
    }

    const resumo = {
      lote_id: lote.lote_id,
      simulado: false,
      aceitos: r.novos + r.atualizados,
      duplicados: 0,
      rejeitados: [...m.rejeitados, ...sug.rejeitadas],
      telefones_sem_vinculo: [],
      ...detalhe,
    };
    await ingestao.registrarLote(this.db, lote.lote_id, 'jira', resumo);
    return resumo;
  }

  private async registrarSugestoes(itens: Sugestao[], mapaTel: Map<string, { empresa_id: string }>) {
    if (itens.length === 0) return { rejeitadas: [] as { chave: string; erro: string }[] };
    await this.sugestoes.registrar(itens, mapaTel);
    return { rejeitadas: [] as { chave: string; erro: string }[] };
  }

  private async enfileirarMetricas(pares: ParMetrica[]) {
    // blocos de 500 pares: jobs pequenos paralelizam melhor no worker
    for (let i = 0; i < pares.length; i += 500) {
      await this.filaMetricas.add('recalcular', { pares: pares.slice(i, i + 500) } as JobRecalcularMetricas, {
        removeOnComplete: 1000,
        removeOnFail: 5000,
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
      });
    }
  }
}
