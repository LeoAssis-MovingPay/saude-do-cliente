import { Inject, Injectable } from '@nestjs/common';
import type {
  Faixa,
  FaixaSaude,
  JobRecalcularMetricas,
  JobRecalcularSaude,
  LookupQuery,
  RespostaLookup,
} from '@saude/contracts';
import { type Banco, type SaudeAtual, acoes, logs, metricas, painel, saude, vinculos } from '@saude/db';
import { type ComponenteCalculado, diaLocal, sugerirAcao } from '@saude/score-engine';
import type { Queue } from 'bullmq';
import { CONFIG, type Config } from '../../config/config';
import { BANCO, FILA_METRICAS, FILA_SAUDE } from '../../infra/infra.module';

const VAZIO: RespostaLookup = {
  calculado_em: null,
  usuario: null,
  empresa: null,
  acao_sugerida: null,
  nao_vinculado: false,
};

@Injectable()
export class SaudeService {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(FILA_METRICAS) private readonly filaMetricas: Queue<JobRecalcularMetricas>,
    @Inject(FILA_SAUDE) private readonly filaSaude: Queue<JobRecalcularSaude | Record<string, never>>,
  ) {}

  /** Recalcula a saúde de todos; com dias > 0, refaz antes as métricas diárias do período. */
  async recalcularTudo(diasMetricas: number, por: string) {
    let pares = 0;
    if (diasMetricas > 0) {
      const lista = await metricas.paresParaReprocessar(this.db, diasMetricas, this.config.FUSO);
      pares = lista.length;
      for (let i = 0; i < lista.length; i += 500)
        await this.filaMetricas.add(
          'recalcular',
          { pares: lista.slice(i, i + 500) },
          {
            removeOnComplete: 1000,
            removeOnFail: 5000,
            attempts: 3,
            backoff: { type: 'exponential', delay: 2000 },
          },
        );
    }
    // a saúde de todos (inclusive quem não tem métrica nova: atritos perdem peso com o tempo)
    await this.filaSaude.add('recalcular-todos', {}, { removeOnComplete: 100, removeOnFail: 500 });
    await logs.gravar(this.db, [
      {
        nivel: 'info',
        origem: 'painel',
        mensagem:
          diasMetricas > 0
            ? `Recálculo pedido: métricas de ${diasMetricas} dias (${pares} pares) e saúde de todos`
            : 'Recálculo pedido: saúde de todos',
        detalhes: { metricas_dias: diasMetricas, pares },
        enviado_por: por,
      },
    ]);
    return { pares, metricas_dias: diasMetricas, ...(await this.andamentoRecalculo()) };
  }

  async andamentoRecalculo() {
    const [m, s] = await Promise.all([
      this.filaMetricas.getJobCounts('waiting', 'active', 'delayed', 'failed'),
      this.filaSaude.getJobCounts('waiting', 'active', 'delayed', 'failed'),
    ]);
    const faltam = (c: Record<string, number>) => (c.waiting ?? 0) + (c.active ?? 0) + (c.delayed ?? 0);
    return {
      metricas_pendentes: faltam(m),
      saude_pendentes: faltam(s),
      concluido: faltam(m) + faltam(s) === 0,
    };
  }

  async lookup(q: LookupQuery): Promise<RespostaLookup> {
    if (q.telefone) {
      const v = (await vinculos.resolverTelefones(this.db, [q.telefone])).get(q.telefone);
      return v ? this.compor(v.usuario_id, v.empresa_id) : { ...VAZIO, nao_vinculado: true };
    }
    if (q.chatwoot_contact_id) {
      const u = await painel.usuarioPorContatoChatwoot(this.db, q.chatwoot_contact_id);
      return u ? this.compor(u.id, u.empresa_id) : { ...VAZIO, nao_vinculado: true };
    }
    const empresa = (await vinculos.resolverGrupos(this.db, [q.grupo_jid as string])).get(
      q.grupo_jid as string,
    );
    return empresa ? this.compor(null, empresa) : { ...VAZIO, nao_vinculado: true };
  }

  async lote(telefones: string[]) {
    const mapa = await vinculos.resolverTelefones(this.db, telefones);
    const itens = await Promise.all(
      telefones.map(async (t) => {
        const v = mapa.get(t);
        return {
          telefone: t,
          ...(v ? await this.compor(v.usuario_id, v.empresa_id) : { ...VAZIO, nao_vinculado: true }),
        };
      }),
    );
    return { itens };
  }

  async mudancas(desde: string) {
    const linhas = await saude.mudancasDeFaixa(this.db, new Date(desde));
    return {
      mudancas: linhas.map((l) => ({
        tipo: l.entidade_tipo,
        id: l.entidade_id,
        score: l.score,
        faixa: l.faixa,
        faixa_anterior: l.faixa_anterior,
        mudou_em: l.faixa_mudou_em,
      })),
    };
  }

  private async compor(usuarioId: string | null, empresaId: string): Promise<RespostaLookup> {
    const [sEmp, sUsr, nomesEmp, nomesUsr] = await Promise.all([
      saude.lerSaudeAtual(this.db, 'empresa', [empresaId]),
      usuarioId ? saude.lerSaudeAtual(this.db, 'usuario', [usuarioId]) : Promise.resolve(new Map()),
      painel.nomesEmpresas(this.db, [empresaId]),
      usuarioId ? painel.nomesUsuarios(this.db, [usuarioId]) : Promise.resolve(new Map<string, string>()),
    ]);
    const e = sEmp.get(empresaId) as SaudeAtual | undefined;
    const u = usuarioId ? (sUsr.get(usuarioId) as SaudeAtual | undefined) : undefined;
    const infoEmp = nomesEmp.get(empresaId);
    if (!e || !infoEmp) return VAZIO; // ainda não calculado

    // sem dados: o painel não sabe dizer nada, então não sugere mexer em prioridade nem gerar nota
    let acao: RespostaLookup['acao_sugerida'] = null;
    if (e.score !== null) {
      const dia = diaLocal(new Date(), this.config.FUSO);
      const notaJa = await acoes.notaRegistradaNoDia(this.db, empresaId, dia, this.config.FUSO);
      acao = sugerirAcao({
        dia,
        empresa: {
          id: empresaId,
          nome: infoEmp.nome,
          score: e.score,
          faixa: e.faixa as Faixa,
          tendencia7d: e.tendencia_7d,
          componentes: e.componentes as ComponenteCalculado[],
          temCriticoAberto: !!e.contexto?.temCriticoAberto,
          temAtritoAltoAtivo: !!e.contexto?.temAtritoAltoAtivo,
        },
        usuario:
          u && u.score !== null
            ? {
                score: u.score,
                faixa: u.faixa as Faixa,
                motivoPrincipal: u.contexto?.motivoPrincipal ?? null,
              }
            : null,
        notaJaRegistrada: notaJa,
      });
    }

    return {
      calculado_em: (u && u.calculado_em < e.calculado_em ? u.calculado_em : e.calculado_em).toISOString(),
      usuario:
        u && usuarioId
          ? {
              id: usuarioId,
              nome: nomesUsr.get(usuarioId) ?? '',
              score: u.score,
              faixa: u.faixa as FaixaSaude,
              tendencia_7d: u.tendencia_7d,
            }
          : null,
      empresa: {
        id: empresaId,
        nome: infoEmp.nome,
        score: e.score,
        faixa: e.faixa as FaixaSaude,
        tendencia_7d: e.tendencia_7d,
        responsavel: infoEmp.responsavel,
      },
      acao_sugerida: acao,
      nao_vinculado: false,
    };
  }
}
