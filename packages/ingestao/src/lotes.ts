import { type LoteJira, type LoteWhatsapp, type ResumoIngestao, areaDoTicket } from '@saude/contracts';
import { type Banco, ingestao, tickets as ticketsRepo, vinculos } from '@saude/db';
import { calcularTemposAtendimento } from '@saude/score-engine';
import { sql } from 'kysely';
import { type ResultadoIngestao, efeitosVazios } from './efeitos';
import { mapearJira, mapearWhatsapp, solicitanteDoTicket } from './mapeamento';
import { registrarSugestoes } from './sugestoes';
import { registrarStatusDsmm } from './suporte';

export interface OpcoesIngestao {
  fuso: string;
}

/**
 * Lote de WhatsApp (Grok ou sync): grava atendimentos e mensagens (idempotente por msg_id), recalcula
 * a 1ª resposta com todas as mensagens conhecidas e registra sugestões. Devolve os pares de métrica.
 */
export async function ingerirWhatsapp(
  db: Banco,
  lote: LoteWhatsapp,
  o: OpcoesIngestao,
): Promise<ResultadoIngestao<ResumoIngestao>> {
  const anterior = await ingestao.loteJaRecebido(db, lote.lote_id);
  if (anterior) return { resumo: anterior as ResumoIngestao, ...efeitosVazios() };

  const telefones = lote.conversas.flatMap((c) => [
    ...c.participantes.filter((p) => p.lado === 'cliente').map((p) => p.telefone),
    ...c.atendimentos.flatMap((a) => a.mensagens.map((m) => m.telefone)),
  ]);
  const jids = lote.conversas.filter((c) => c.tipo === 'grupo').map((c) => c.conversa_id);
  const [mapaTel, mapaGrupos, motivos] = await Promise.all([
    vinculos.resolverTelefones(db, telefones),
    vinculos.resolverGrupos(db, jids),
    vinculos.motivosAtivos(db),
  ]);

  const m = mapearWhatsapp(lote, mapaTel, mapaGrupos, motivos, o.fuso);

  // grupos que o painel ainda não conhece ficam pendentes para alguém associar na tela de cadastro
  const gruposNovos = lote.conversas.filter((c) => c.tipo === 'grupo' && !mapaGrupos.has(c.conversa_id));
  if (gruposNovos.length) {
    await db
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

  const novas = await db.transaction().execute(async (trx) => {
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

  await registrarSugestoes(db, lote.sugestoes, mapaTel);

  const resumo: ResumoIngestao = {
    lote_id: lote.lote_id,
    aceitos: novas,
    duplicados: m.mensagens.length - novas,
    rejeitados: m.rejeitados,
    telefones_sem_vinculo: m.telefonesSemVinculo,
  };
  await ingestao.registrarLote(db, lote.lote_id, 'whatsapp', resumo);
  return { resumo, pares: m.pares, saude: { usuarios: [], empresas: [] } };
}

export async function ingerirJira(db: Banco, lote: LoteJira, o: OpcoesIngestao) {
  if (!lote.simular) {
    const anterior = await ingestao.loteJaRecebido(db, lote.lote_id);
    if (anterior) return { resumo: anterior as ResumoIngestao, ...efeitosVazios() };
  }

  const [resolver, motivos] = await Promise.all([
    vinculos.criarResolvedorJira(db, lote.tickets.map(solicitanteDoTicket)),
    vinculos.motivosAtivos(db),
  ]);
  const m = mapearJira(lote, resolver, motivos, o.fuso);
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
    const resumo = {
      lote_id: lote.lote_id,
      simulado: true,
      aceitos: m.tickets.length,
      duplicados: 0,
      rejeitados: m.rejeitados,
      telefones_sem_vinculo: [],
      ...detalhe,
    };
    return { resumo, ...efeitosVazios() };
  }

  const r = await db.transaction().execute(async (trx) => {
    const x = await ingestao.upsertTickets(trx, m.tickets);
    await ticketsRepo.gravarVinculos(trx, m.vinculos);
    return x;
  });
  await ticketsRepo.recalcularTicketEmpresas(db);
  // modo Suporte: demandas que esperam uma DSMM deste lote
  await registrarStatusDsmm(
    db,
    lote.tickets
      .filter((t) => areaDoTicket(t.chave) === 'dev')
      .map((t) => ({
        chave: t.chave,
        status: t.status,
        categoria: t.status_categoria ?? null,
        resolucao: t.resolucao ?? null,
      })),
  );
  await registrarSugestoes(db, lote.sugestoes, new Map());

  // SUP sem empresa: pendência na Entrada de clientes (idempotente por ref + motivo)
  for (const t of m.supSemEmpresa) {
    await db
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
    await db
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

  // tickets mudam o score mesmo sem mudar métricas diárias: recalcula quem é afetado pelos tickets do lote
  const afetadas = await db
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

  const resumo = {
    lote_id: lote.lote_id,
    simulado: false,
    aceitos: r.novos + r.atualizados,
    duplicados: 0,
    rejeitados: m.rejeitados,
    telefones_sem_vinculo: [],
    ...detalhe,
  };
  await ingestao.registrarLote(db, lote.lote_id, 'jira', resumo);
  return { resumo, pares: m.pares, saude: { usuarios: m.usuarios, empresas } };
}
