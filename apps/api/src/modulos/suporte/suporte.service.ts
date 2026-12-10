import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AtualizacaoDemanda,
  AtualizacaoImpedimento,
  NovaDemanda,
  NovoImpedimento,
  StatusDemanda,
} from '@saude/contracts';
import { type Banco, suporte } from '@saude/db';
import type { Chamador } from '../../comum/auth';
import { BANCO } from '../../infra/infra.module';

export const ROTULO_STATUS: Record<StatusDemanda, string> = {
  triagem: 'Triagem',
  sem_dono: 'Sem dono',
  em_andamento: 'Em andamento',
  aguardando_cliente: 'Aguardando cliente',
  aguardando_dev: 'Aguardando dev',
  concluida: 'Concluída',
  descartada: 'Descartada',
};
const ROTULO_PRIORIDADE = { critica: 'Crítica', alta: 'Alta', media: 'Média', baixa: 'Baixa' } as const;
const ROTULO_ORIGEM = {
  manual: 'no painel',
  slack: 'pelo Slack',
  whatsapp: 'pelo WhatsApp',
  jira: 'pelo Jira',
};

type Evento = Parameters<typeof suporte.registrarEventos>[1][number];

/**
 * Regras do modo Suporte:
 * - o que chega por token (Grok, Slack) entra em 'triagem'; o que uma pessoa cria no painel já vai para a fila;
 * - dar dono a uma demanda sem dono (ou em triagem) coloca em andamento; voltar para "Sem dono" tira o dono;
 * - toda mudança vira um evento na linha do tempo da demanda;
 * - impedimento resolvido avisa na linha do tempo de cada demanda que ele travava.
 */
@Injectable()
export class SuporteService {
  constructor(@Inject(BANCO) private readonly db: Banco) {}

  async criarDemanda(d: NovaDemanda, quem: Chamador) {
    if (d.empresa_id && !(await suporte.nomeEmpresa(this.db, d.empresa_id)))
      throw new BadRequestException({ erro: 'empresa_inexistente' });
    if (d.dono_id && !(await suporte.nomeConta(this.db, d.dono_id)))
      throw new BadRequestException({ erro: 'dono_inexistente' });

    const pessoa = !!quem.conta;
    const status: StatusDemanda = !pessoa ? 'triagem' : d.dono_id ? 'em_andamento' : 'sem_dono';
    return this.db.transaction().execute(async (trx) => {
      const criada = await suporte.inserirDemanda(trx, {
        titulo: d.titulo,
        descricao: d.descricao,
        origem: d.origem,
        origem_ref: d.origem_ref,
        origem_link: d.origem_link ?? null,
        status,
        prioridade: d.prioridade,
        empresa_id: d.empresa_id,
        solicitante: d.solicitante,
        dono_id: d.dono_id,
        ticket_chave: d.ticket_chave?.toUpperCase() ?? null,
        prazo_em: d.prazo_em,
        criado_por: quem.nome,
      });
      if (!criada) {
        // a mesma mensagem já virou demanda: devolve a que existe
        const existente = await suporte.porOrigem(trx, d.origem, d.origem_ref as string);
        return { ...existente, duplicada: true };
      }
      await suporte.registrarEventos(trx, [
        {
          demanda_id: criada.id,
          tipo: 'criada',
          texto: `Criada ${ROTULO_ORIGEM[d.origem]}${pessoa ? '' : ' e enviada para a triagem'}`,
          autor: quem.nome,
        },
      ]);
      return { ...criada, duplicada: false };
    });
  }

  async atualizarDemanda(id: string, m: AtualizacaoDemanda, quem: Chamador) {
    return this.db.transaction().execute(async (trx) => {
      const atual = await suporte.demandaCrua(trx, id);
      if (!atual) throw new NotFoundException({ erro: 'demanda_inexistente' });

      const campos: Parameters<typeof suporte.atualizarDemanda>[2] = {};
      const eventos: Evento[] = [];
      const ev = (tipo: Evento['tipo'], texto: string) =>
        eventos.push({ demanda_id: id, tipo, texto, autor: quem.nome });

      let status = m.status ?? atual.status;
      let dono = m.dono_id !== undefined ? m.dono_id : atual.dono_id;
      // mover para "Sem dono" tira o dono; dar dono a quem não tinha põe em andamento
      if (m.status === 'sem_dono' && m.dono_id === undefined) dono = null;
      if (m.status === undefined && dono && !atual.dono_id && ['triagem', 'sem_dono'].includes(atual.status))
        status = 'em_andamento';

      if (dono !== atual.dono_id) {
        const nome = dono ? await suporte.nomeConta(trx, dono) : null;
        if (dono && !nome) throw new BadRequestException({ erro: 'dono_inexistente' });
        campos.dono_id = dono;
        ev('dono', nome ? `Dono: ${nome}` : 'Ficou sem dono');
      }
      if (status !== atual.status) {
        campos.status = status;
        campos.status_desde = new Date();
        campos.concluida_em = status === 'concluida' ? new Date() : null;
        ev('status', `${ROTULO_STATUS[atual.status]} → ${ROTULO_STATUS[status]}`);
      }
      if (m.prioridade && m.prioridade !== atual.prioridade) {
        campos.prioridade = m.prioridade;
        ev(
          'campo',
          `Prioridade: ${ROTULO_PRIORIDADE[atual.prioridade]} → ${ROTULO_PRIORIDADE[m.prioridade]}`,
        );
      }
      if (m.empresa_id !== undefined && m.empresa_id !== atual.empresa_id) {
        const nome = m.empresa_id ? await suporte.nomeEmpresa(trx, m.empresa_id) : null;
        if (m.empresa_id && !nome) throw new BadRequestException({ erro: 'empresa_inexistente' });
        campos.empresa_id = m.empresa_id;
        ev('campo', nome ? `Empresa: ${nome}` : 'Empresa removida');
      }
      if (m.ticket_chave !== undefined) {
        const chave = m.ticket_chave?.toUpperCase() ?? null;
        if (chave !== atual.ticket_chave) {
          campos.ticket_chave = chave;
          ev('campo', chave ? `Ticket vinculado: ${chave}` : 'Ticket desvinculado');
        }
      }
      if (m.prazo_em !== undefined) {
        const novo = m.prazo_em ? new Date(m.prazo_em) : null;
        if ((novo?.getTime() ?? null) !== (atual.prazo_em ? new Date(atual.prazo_em).getTime() : null)) {
          campos.prazo_em = novo;
          ev(
            'campo',
            novo
              ? `Prazo: ${novo.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`
              : 'Prazo removido',
          );
        }
      }
      if (m.titulo && m.titulo !== atual.titulo) {
        campos.titulo = m.titulo;
        ev('campo', `Título alterado (antes: "${atual.titulo}")`);
      }
      if (m.descricao !== undefined && m.descricao !== atual.descricao) {
        campos.descricao = m.descricao;
        ev('campo', 'Descrição alterada');
      }

      if (!Object.keys(campos).length) return atual;
      const nova = await suporte.atualizarDemanda(trx, id, campos);
      await suporte.registrarEventos(trx, eventos);
      return nova;
    });
  }

  async comentar(id: string, texto: string, quem: Chamador) {
    const atual = await suporte.demandaCrua(this.db, id);
    if (!atual) throw new NotFoundException({ erro: 'demanda_inexistente' });
    await this.db.transaction().execute(async (trx) => {
      await suporte.registrarEventos(trx, [{ demanda_id: id, tipo: 'comentario', texto, autor: quem.nome }]);
      await suporte.atualizarDemanda(trx, id, {});
    });
    return { ok: true };
  }

  // ---------------- Impedimentos ----------------

  async criarImpedimento(i: NovoImpedimento, quem: Chamador) {
    return this.db.transaction().execute(async (trx) => {
      const criado = await suporte.inserirImpedimento(trx, {
        titulo: i.titulo,
        descricao: i.descricao,
        tipo: i.tipo,
        recurso: i.recurso,
        alcance: i.alcance,
        responsavel: i.responsavel,
        reportado_por: quem.nome,
        origem: i.origem,
        origem_ref: i.origem_ref,
        origem_link: i.origem_link ?? null,
      });
      if (!criado) {
        const existente = await suporte.impedimentoPorOrigem(trx, i.origem, i.origem_ref as string);
        return { ...existente, duplicado: true };
      }
      await this.ligar(trx, criado.id, criado.titulo, i.demanda_ids, quem);
      return { ...criado, duplicado: false };
    });
  }

  async atualizarImpedimento(id: string, m: AtualizacaoImpedimento, quem: Chamador) {
    return this.db.transaction().execute(async (trx) => {
      const atual = await suporte.impedimentoCru(trx, id);
      if (!atual) throw new NotFoundException({ erro: 'impedimento_inexistente' });
      const { status, ...resto } = m;
      const campos: Parameters<typeof suporte.atualizarImpedimento>[2] = { ...resto };
      const eventos: Evento[] = [];
      if (status && status !== atual.status) {
        campos.status = status;
        if (status === 'escalado') campos.escalado_em = atual.escalado_em ?? new Date();
        campos.resolvido_em = status === 'resolvido' ? new Date() : null;
        const ligadas = await suporte.demandasDoImpedimento(trx, id);
        const texto =
          status === 'resolvido'
            ? `Impedimento resolvido: ${atual.titulo}${m.resolucao ? ` (${m.resolucao})` : ''}. A demanda voltou para a fila.`
            : status === 'escalado'
              ? `Impedimento escalado${atual.responsavel || m.responsavel ? ` para ${m.responsavel ?? atual.responsavel}` : ''}: ${atual.titulo}`
              : `Impedimento reaberto: ${atual.titulo}`;
        for (const d of ligadas)
          if (!['concluida', 'descartada'].includes(d.status))
            eventos.push({ demanda_id: d.id, tipo: 'impedimento', texto, autor: quem.nome });
      }
      const novo = await suporte.atualizarImpedimento(trx, id, campos);
      await suporte.registrarEventos(trx, eventos);
      return novo;
    });
  }

  async vincular(impedimentoId: string, demandaId: string, quem: Chamador) {
    return this.db.transaction().execute(async (trx) => {
      const imp = await suporte.impedimentoCru(trx, impedimentoId);
      if (!imp) throw new NotFoundException({ erro: 'impedimento_inexistente' });
      if (!(await suporte.demandaCrua(trx, demandaId)))
        throw new NotFoundException({ erro: 'demanda_inexistente' });
      const ligadas = await this.ligar(trx, impedimentoId, imp.titulo, [demandaId], quem);
      return { ligada: ligadas.length > 0 };
    });
  }

  async desvincular(impedimentoId: string, demandaId: string, quem: Chamador) {
    return this.db.transaction().execute(async (trx) => {
      const imp = await suporte.impedimentoCru(trx, impedimentoId);
      if (!imp) throw new NotFoundException({ erro: 'impedimento_inexistente' });
      const ok = await suporte.desvincular(trx, impedimentoId, demandaId);
      if (ok)
        await suporte.registrarEventos(trx, [
          {
            demanda_id: demandaId,
            tipo: 'impedimento',
            texto: `Desligada do impedimento: ${imp.titulo}`,
            autor: quem.nome,
          },
        ]);
      return { desligada: ok };
    });
  }

  private async ligar(
    trx: Banco,
    impedimentoId: string,
    titulo: string,
    demandaIds: string[],
    quem: Chamador,
  ) {
    const ligadas = await suporte.vincular(trx, impedimentoId, [...new Set(demandaIds)]);
    await suporte.registrarEventos(
      trx,
      ligadas.map((d) => ({
        demanda_id: d,
        tipo: 'impedimento' as const,
        texto: `Bloqueada por impedimento interno: ${titulo}`,
        autor: quem.nome,
      })),
    );
    return ligadas;
  }
}
