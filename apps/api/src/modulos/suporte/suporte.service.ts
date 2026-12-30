import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  type AtualizacaoMassa,
  type ContextoDemanda,
  type ContextoPronto,
  type FotoConversas,
  type NovaDsmm,
  type NovoMembroEquipe,
  type RegrasSuporte,
  type RevisaoPronta,
  type SugestaoEncerrar,
  acaoDaRevisao,
  areaDoTicket,
  linkDaConversa,
  motivoParaPular,
  normalizarTelefone,
  rascunhoDsmm,
  rascunhoDsmmMassa,
  rotinaParada,
} from '@saude/contracts';
import type {
  AtualizacaoDemanda,
  AtualizacaoImpedimento,
  NovaDemanda,
  NovoImpedimento,
  StatusDemanda,
} from '@saude/contracts';
import { type Banco, logs, regrasSuporte, suporte } from '@saude/db';
import { ClienteJira, ErroJira, avaliarMassa } from '@saude/ingestao';
import type { Chamador } from '../../comum/auth';
import { CONFIG, type Config } from '../../config/config';
import { BANCO } from '../../infra/infra.module';
import { rotinasSuporte } from './rotinas';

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

/** Quem digita uma DSMM no campo do ticket quer dizer a DSMM: cada chave vai para o seu campo. */
function separarChaves(chave: string | null | undefined): { ticket: string | null; dsmm: string | null } {
  const c = chave?.trim().toUpperCase() || null;
  return c && areaDoTicket(c) === 'dev' ? { ticket: null, dsmm: c } : { ticket: c, dsmm: null };
}

/** Título provisório de quem veio de "Virar demanda"; o Grok troca por um de verdade. */
const tituloDoTrecho = (texto: string) => texto.replace(/\s+/g, ' ').trim().slice(0, 120);

/** O encerramento usa o horário e os dias da rotina `demandas`, com a chave e o intervalo dele. */
const rotinaDeEncerrar = (r: RegrasSuporte): RegrasSuporte['rotina'] => ({
  ...r.rotina,
  ativa: r.encerramento.ativa,
  intervalo_min: r.encerramento.intervalo_h * 60,
});

type Evento = Parameters<typeof suporte.registrarEventos>[1][number];

/**
 * Regras do modo Suporte:
 * - o que chega por token (Grok, Slack) entra em 'triagem'; o que uma pessoa cria no painel já vai para a fila;
 * - dar dono a uma demanda sem dono (ou em triagem) coloca em andamento; voltar para "Sem dono" tira o dono;
 * - toda mudança vira um evento na linha do tempo da demanda;
 * - ligar uma DSMM põe a demanda em 'aguardando_dev'; quando ela fecha, @saude/ingestao traz de volta e avisa;
 * - o mesmo assunto na mesma conversa não vira outra demanda: entra na que já está aberta;
 * - impedimento resolvido avisa na linha do tempo de cada demanda que ele travava.
 */
@Injectable()
export class SuporteService {
  private readonly jira: ClienteJira;

  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(CONFIG) config: Config,
  ) {
    this.jira = new ClienteJira(config);
  }

  /** Links do Chatwoot saem com o endereço definido em Regras; no banco fica o que a rotina mandou. */
  async comLinks<T extends { origem_link: string | null }>(itens: T[]): Promise<T[]> {
    const { chatwoot } = (await regrasSuporte.regras(this.db)).links;
    return itens.map((i) => ({ ...i, origem_link: linkDaConversa(i.origem_link, chatwoot) }));
  }

  async criarDemanda(d: NovaDemanda, quem: Chamador) {
    if (d.empresa_id && !(await suporte.nomeEmpresa(this.db, d.empresa_id)))
      throw new BadRequestException({ erro: 'empresa_inexistente' });
    if (d.dono_id && !(await suporte.nomeConta(this.db, d.dono_id)))
      throw new BadRequestException({ erro: 'dono_inexistente' });

    const pessoa = !!quem.conta;
    const { ticket, dsmm } = separarChaves(d.ticket_chave);
    const status: StatusDemanda = !pessoa
      ? 'triagem'
      : dsmm
        ? 'aguardando_dev'
        : d.dono_id
          ? 'em_andamento'
          : 'sem_dono';
    return this.db.transaction().execute(async (trx) => {
      if (d.origem_ref) {
        const existente = await suporte.porOrigem(trx, d.origem, d.origem_ref);
        if (existente) return { ...existente, duplicada: true };
      }
      const conversa = d.conversa_ref ? await suporte.conversa(trx, d.conversa_ref) : undefined;
      if (d.conversa_ref && d.assunto) {
        await suporte.travarAssunto(trx, d.assunto);
        const aberta = await suporte.abertaNaConversa(trx, d.conversa_ref, d.assunto);
        if (aberta) return this.juntarNaAberta(trx, aberta, d, quem);
      }
      const criada = await suporte.inserirDemanda(trx, {
        titulo: d.titulo,
        descricao: d.descricao,
        origem: d.origem,
        origem_ref: d.origem_ref,
        origem_link: d.origem_link ?? null,
        status,
        prioridade: d.prioridade,
        empresa_id: d.empresa_id ?? conversa?.empresa_id ?? null,
        solicitante: d.solicitante,
        dono_id: d.dono_id,
        ticket_chave: ticket,
        dsmm_chave: dsmm,
        prazo_em: d.prazo_em,
        criado_por: quem.nome,
        assunto: d.assunto,
        assunto_rotulo: d.assunto ? d.assunto_rotulo : null,
        conversa_ref: d.conversa_ref,
        contexto: d.contexto ? JSON.stringify(d.contexto) : null,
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
      if (d.assunto) await avaliarMassa(trx, d.assunto);
      return { ...criada, duplicada: false };
    });
  }

  /** O cliente voltou ao mesmo assunto na mesma conversa: soma os trechos novos na demanda aberta. */
  private async juntarNaAberta(
    trx: Banco,
    aberta: NonNullable<Awaited<ReturnType<typeof suporte.abertaNaConversa>>>,
    d: NovaDemanda,
    quem: Chamador,
  ) {
    const antes = (aberta.contexto ?? null) as ContextoDemanda | null;
    const vistos = new Set(antes?.trechos.map((t) => `${t.quando}|${t.texto}`));
    const novos = (d.contexto?.trechos ?? []).filter((t) => !vistos.has(`${t.quando}|${t.texto}`));
    // a mesma leitura mandada de novo não vira "cliente falou de novo"
    if (!novos.length) return { ...aberta, duplicada: true };
    // o Grok leu a conversa inteira de novo: o que ele diz agora vale mais; o que ele não disse, fica o de antes
    const contexto = d.contexto && {
      ...antes,
      ...Object.fromEntries(Object.entries(d.contexto).filter(([, v]) => v !== null)),
      trechos: [...(antes?.trechos ?? []), ...novos].slice(-20),
    };
    const nova = await suporte.atualizarDemanda(trx, aberta.id, {
      ...(contexto ? { contexto: JSON.stringify(contexto) } : {}),
      // falou de novo: a sugestão de encerrar não vale mais
      encerrar: null,
      // cliente respondeu: a bola volta para o suporte
      ...(aberta.status === 'aguardando_cliente'
        ? { status: 'em_andamento' as const, status_desde: new Date() }
        : {}),
      ...(!aberta.prazo_em && d.prazo_em ? { prazo_em: d.prazo_em } : {}),
    });
    await suporte.registrarEventos(trx, [
      {
        demanda_id: aberta.id,
        tipo: 'cliente',
        texto: `Cliente falou de novo sobre isso: ${d.titulo}`,
        autor: quem.nome,
      },
    ]);
    return { ...nova, duplicada: true, juntada: true };
  }

  async atualizarDemanda(id: string, m: AtualizacaoDemanda, quem: Chamador) {
    return this.db.transaction().execute(async (trx) => {
      const atual = await suporte.travarDemanda(trx, id);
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

      // DSMM digitada no campo do ticket vai para o campo dela
      const doTicket = m.ticket_chave !== undefined ? separarChaves(m.ticket_chave) : null;
      const dsmm = m.dsmm_chave !== undefined ? m.dsmm_chave : doTicket?.dsmm ? doTicket.dsmm : undefined;
      const mudouDsmm = dsmm !== undefined && dsmm !== atual.dsmm_chave;
      if (mudouDsmm) {
        campos.dsmm_chave = dsmm;
        campos.dsmm_status = null;
        campos.dsmm_fase = null;
        ev('dsmm', dsmm ? `DSMM ligada: ${dsmm}` : `DSMM desligada: ${atual.dsmm_chave}`);
        // ligar a DSMM já põe para aguardar; na triagem, só depois que alguém aceitar
        if (dsmm && m.status === undefined && ['sem_dono', 'em_andamento'].includes(status))
          status = 'aguardando_dev';
      }

      if (dono !== atual.dono_id) {
        const nome = dono ? await suporte.nomeConta(trx, dono) : null;
        if (dono && !nome) throw new BadRequestException({ erro: 'dono_inexistente' });
        campos.dono_id = dono;
        ev('dono', nome ? `Dono: ${nome}` : 'Ficou sem dono');
      }
      if (status !== atual.status) {
        campos.status = status;
        campos.status_desde = new Date();
        campos.encerrar = null;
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
      if (doTicket && !doTicket.dsmm) {
        const chave = doTicket.ticket;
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

      const mudouAssunto = m.assunto !== undefined && m.assunto !== atual.assunto;
      if (mudouAssunto) {
        campos.assunto = m.assunto;
        campos.assunto_rotulo = null;
        campos.problema_id = null;
        ev('campo', m.assunto ? `Assunto: ${m.assunto}` : 'Assunto removido');
      }

      if (!Object.keys(campos).length) return atual;
      const nova = await suporte.atualizarDemanda(trx, id, campos);
      await suporte.registrarEventos(trx, eventos);
      if (m.assunto && (mudouAssunto || campos.empresa_id)) await avaliarMassa(trx, m.assunto);
      else if (campos.empresa_id && atual.assunto) await avaliarMassa(trx, atual.assunto);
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

  // ---------------- Contexto pelo Grok ----------------

  private async enfileirarContexto(id: string) {
    await suporte.atualizarDemanda(this.db, id, { contexto_pedido_em: new Date() });
    await regrasSuporte.pedirRodada(this.db);
  }

  async pedirContexto(id: string, quem: Chamador) {
    const d = await suporte.demandaCrua(this.db, id);
    if (!d) throw new NotFoundException({ erro: 'demanda_inexistente' });
    if (!d.conversa_ref) throw new BadRequestException({ erro: 'demanda_sem_conversa_do_whatsapp' });
    if (!d.contexto_pedido_em) {
      await this.enfileirarContexto(id);
      await suporte.registrarEventos(this.db, [
        { demanda_id: id, tipo: 'campo', texto: 'Contexto pedido ao Grok', autor: quem.nome },
      ]);
    }
    return { ok: true };
  }

  /** Não mexe em situação, dono nem prioridade. Assunto e título só entram onde ninguém escolheu ainda. */
  async gravarContexto(id: string, c: ContextoPronto, quem: Chamador) {
    return this.db.transaction().execute(async (trx) => {
      const d = await suporte.travarDemanda(trx, id);
      if (!d) throw new NotFoundException({ erro: 'demanda_inexistente' });
      const ev = (texto: string) =>
        suporte.registrarEventos(trx, [{ demanda_id: id, tipo: 'campo', texto, autor: quem.nome }]);
      if ('falhou' in c) {
        await suporte.atualizarDemanda(trx, id, { contexto_pedido_em: null });
        await ev('O Grok não conseguiu montar o contexto');
        return { ok: true };
      }
      const antes = d.contexto as ContextoDemanda | null;
      const provisorio = !antes?.resumo && antes?.trechos.some((t) => tituloDoTrecho(t.texto) === d.titulo);
      const assunto = !d.assunto && c.assunto ? c.assunto : null;
      await suporte.atualizarDemanda(trx, id, {
        contexto_pedido_em: null,
        contexto: JSON.stringify({
          ...c.contexto,
          trechos: c.contexto.trechos.length ? c.contexto.trechos : (antes?.trechos ?? []),
        }),
        ...(provisorio && c.titulo ? { titulo: c.titulo } : {}),
        ...(assunto ? { assunto, assunto_rotulo: c.assunto_rotulo } : {}),
      });
      await ev(antes?.resumo ? 'Contexto atualizado pelo Grok' : 'Contexto escrito pelo Grok');
      if (assunto) await avaliarMassa(trx, assunto);
      return { ok: true };
    });
  }

  // ---------------- Encerramento ----------------

  /** Mesma pergunta da rotina `demandas` ("é hora?"), com o intervalo próprio e o horário das regras. */
  async entradaDaRevisao() {
    const [entrada, regras, estado] = await Promise.all([
      suporte.entradaDaRevisao(this.db),
      regrasSuporte.regras(this.db),
      suporte.estadoRotinas(this.db),
    ]);
    return {
      ...entrada,
      ia: regras.encerramento.ia,
      dias_parada: regras.encerramento.dias_parada,
      pular: motivoParaPular(rotinaDeEncerrar(regras), {
        agora: new Date(),
        ultima: estado.revisao_em,
        pedido: estado.revisao_pedido_em,
      }),
    };
  }

  async gravarRevisao(r: RevisaoPronta, quem: Chamador) {
    const modo = (await regrasSuporte.regras(this.db)).encerramento.demandas;
    const conversas = await suporte.encerrarConversas(this.db, r.conversas);
    let concluidas = 0;
    let sugeridas = 0;
    for (const d of r.demandas) {
      const feito = await this.revisarDemanda(d, modo, quem);
      if (feito === 'concluir') concluidas++;
      if (feito === 'sugerir') sugeridas++;
    }
    if (r.fim) await suporte.marcarRevisao(this.db);
    return { conversas, concluidas, sugeridas };
  }

  private revisarDemanda(
    d: RevisaoPronta['demandas'][number],
    modo: RegrasSuporte['encerramento']['demandas'],
    quem: Chamador,
  ) {
    return this.db.transaction().execute(async (trx) => {
      const atual = await suporte.travarDemanda(trx, d.id);
      // mudou enquanto a rotina lia: quem mexeu sabe mais do que ela
      if (!atual || atual.dsmm_chave || ['concluida', 'descartada', 'aguardando_dev'].includes(atual.status))
        return null;
      if (!d.resolvida) {
        if (atual.encerrar) await suporte.atualizarDemanda(trx, d.id, { encerrar: null });
        return null;
      }
      const acao = acaoDaRevisao(modo, atual);
      const sugestao: SugestaoEncerrar = {
        motivo: d.motivo,
        trechos: d.trechos,
        em: new Date().toISOString(),
      };
      const concluir = acao === 'concluir';
      await suporte.atualizarDemanda(trx, d.id, {
        // fica guardado também na concluída: é a explicação de por que ela fechou
        encerrar: JSON.stringify(sugestao),
        ...(concluir
          ? { status: 'concluida' as const, status_desde: new Date(), concluida_em: new Date() }
          : {}),
      });
      if (concluir || (atual.encerrar as SugestaoEncerrar | null)?.motivo !== d.motivo)
        await suporte.registrarEventos(trx, [
          {
            demanda_id: d.id,
            tipo: concluir ? 'status' : 'campo',
            texto: concluir
              ? `${ROTULO_STATUS[atual.status]} → ${ROTULO_STATUS.concluida} pela rotina de encerramento: ${d.motivo}`
              : `Parece resolvida: ${d.motivo}`,
            autor: quem.nome,
          },
        ]);
      return acao;
    });
  }

  /** "Ainda não": some a sugestão. A rotina só volta a sugerir se a conversa andar. */
  async manterDemanda(id: string, quem: Chamador) {
    const d = await suporte.demandaCrua(this.db, id);
    if (!d) throw new NotFoundException({ erro: 'demanda_inexistente' });
    if (d.encerrar) {
      await suporte.atualizarDemanda(this.db, id, { encerrar: null });
      await suporte.registrarEventos(this.db, [
        { demanda_id: id, tipo: 'campo', texto: 'Ainda não está resolvida', autor: quem.nome },
      ]);
    }
    return { ok: true };
  }

  async reabrirConversa(ref: string) {
    if (!(await suporte.reabrirConversa(this.db, ref)))
      throw new NotFoundException({ erro: 'conversa_inexistente' });
    return { ok: true };
  }

  async encerrarAgora(quem: Chamador) {
    await suporte.pedirRevisao(this.db);
    await this.anotar(`Encerramento pedido por ${quem.nome}`);
    return { ok: true };
  }

  // ---------------- DSMM ----------------

  async rascunhoDsmm(id: string) {
    const crua = await suporte.obterDemanda(this.db, id);
    if (!crua) throw new NotFoundException({ erro: 'demanda_inexistente' });
    const d = (await this.comLinks([crua]))[0] ?? crua;
    const contexto = d.contexto as ContextoDemanda | null;
    const [parecidas, tickets] = await Promise.all([
      suporte.dsmmsParecidas(this.db, `${d.titulo} ${d.assunto_rotulo ?? ''}`),
      d.empresa_id ? suporte.ticketsDaEmpresa(this.db, d.empresa_id) : [],
    ]);
    return {
      jira_configurado: this.jira.configurado,
      rascunho: rascunhoDsmm({ ...d, customer_id: d.empresa_customer_id, contexto }),
      parecidas: parecidas.filter((p) => p.chave !== d.dsmm_chave),
      tickets,
    };
  }

  /** Cria no Jira e liga à demanda. A linha fica travada até o Jira responder: clique duplo não abre duas. */
  async abrirDsmm(id: string, dados: NovaDsmm, quem: Chamador) {
    if (!quem.conta) throw new BadRequestException({ erro: 'so_pessoa_abre_dsmm' });
    if (!this.jira.configurado) throw new ServiceUnavailableException({ erro: 'jira_nao_configurado' });
    return this.db.transaction().execute(async (trx) => {
      const d = await suporte.travarDemanda(trx, id);
      if (!d) throw new NotFoundException({ erro: 'demanda_inexistente' });
      if (d.dsmm_chave) throw new ConflictException({ erro: `demanda_ja_ligada_a_${d.dsmm_chave}` });
      const customer = d.empresa_id
        ? ((await suporte.obterDemanda(trx, id))?.empresa_customer_id ?? null)
        : null;

      let chave: string;
      try {
        chave = await this.jira.criarDsmm(dados, quem.nome, customer);
      } catch (e) {
        if (e instanceof ErroJira) throw new BadGatewayException({ erro: `Jira: ${e.message}` });
        throw e;
      }
      // a DSMM já existe: daqui em diante nada pode desfazer a ligação dela com a demanda
      let vinculo = '';
      if (d.ticket_chave) {
        try {
          await this.jira.ligar(chave, d.ticket_chave);
          vinculo = ` e ligada a ${d.ticket_chave}`;
        } catch {
          vinculo = `, mas não consegui ligar a ${d.ticket_chave}: ligue pelo Jira`;
        }
      }
      const espera = ['sem_dono', 'em_andamento', 'triagem'].includes(d.status);
      await suporte.atualizarDemanda(trx, id, {
        dsmm_chave: chave,
        dsmm_status: null,
        dsmm_fase: null,
        dono_id: d.dono_id ?? quem.conta?.id ?? null,
        ...(espera ? { status: 'aguardando_dev' as const, status_desde: new Date() } : {}),
      });
      await suporte.registrarEventos(trx, [
        { demanda_id: id, tipo: 'dsmm', texto: `${chave} aberta no Jira${vinculo}`, autor: quem.nome },
        ...(espera
          ? [
              {
                demanda_id: id,
                tipo: 'status' as const,
                texto: `${ROTULO_STATUS[d.status]} → ${ROTULO_STATUS.aguardando_dev}`,
                autor: quem.nome,
              },
            ]
          : []),
      ]);
      return { chave };
    });
  }

  // ---------------- Rotinas ----------------

  async rotinas() {
    const [r, log, logEncerrar, regras] = await Promise.all([
      suporte.estadoRotinas(this.db),
      logs.ultimoDe(this.db, 'grok.demandas'),
      logs.ultimoDe(this.db, 'grok.encerrar'),
      regrasSuporte.regras(this.db),
    ]);
    return rotinasSuporte({
      agora: new Date(),
      regras: regras.rotina,
      foto: r.ultima_foto,
      logDemandas: log ?? null,
      encerrar: rotinaDeEncerrar(regras),
      revisao: r.revisao_em,
      logEncerrar: logEncerrar ?? null,
      jiraConfigurado: this.jira.configurado,
      dsmmLidaEm: r.dsmm_lida_em,
      dsmmErro: r.dsmm_erro,
    });
  }

  // ---------------- Regras ----------------

  async regras() {
    const [regras, autor, equipe, candidatos, estado] = await Promise.all([
      regrasSuporte.regras(this.db),
      regrasSuporte.autoria(this.db),
      regrasSuporte.equipe(this.db),
      regrasSuporte.candidatos(this.db),
      suporte.estadoRotinas(this.db),
    ]);
    const { ultima_foto: ultima, pedido_em: pedido, revisao_em, revisao_pedido_em } = estado;
    return {
      regras,
      atualizado_por: autor?.atualizado_por ?? null,
      atualizado_em: autor?.atualizado_em ?? null,
      equipe,
      candidatos,
      ultima_rodada: ultima,
      rodada_pedida: !!pedido && (!ultima || pedido > ultima),
      ultima_revisao: revisao_em,
      revisao_pedida: !!revisao_pedido_em && (!revisao_em || revisao_pedido_em > revisao_em),
    };
  }

  async salvarRegras(r: RegrasSuporte, quem: Chamador) {
    const antes = await regrasSuporte.regras(this.db);
    const mudou = (Object.keys(r) as (keyof RegrasSuporte)[]).flatMap((secao) =>
      Object.entries(r[secao])
        .filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(antes[secao][k as never]))
        .map(([k]) => `${secao}.${k}`),
    );
    if (!mudou.length) return { ok: true };
    await regrasSuporte.salvarRegras(this.db, r, quem.nome);
    await this.anotar(`Regras alteradas por ${quem.nome}: ${mudou.join(', ')}`, { antes, depois: r });
    return { ok: true };
  }

  async rodarAgora(quem: Chamador) {
    await regrasSuporte.pedirRodada(this.db);
    await this.anotar(`Rodada pedida por ${quem.nome}`);
    return { ok: true };
  }

  /** Mudou a equipe: pede uma rodada, que relê as conversas e corrige quem está esperando. */
  async incluirNaEquipe(m: NovoMembroEquipe, quem: Chamador) {
    await regrasSuporte.incluirNaEquipe(this.db, m.telefone, m.nome);
    await regrasSuporte.pedirRodada(this.db);
    await this.anotar(`${quem.nome} incluiu ${m.nome} na equipe do suporte`);
    return { ok: true };
  }

  async tirarDaEquipe(telefone: string, quem: Chamador) {
    if (!(await regrasSuporte.tirarDaEquipe(this.db, telefone)))
      throw new BadRequestException({ erro: 'telefone_vem_do_env_ou_nao_esta_na_equipe' });
    await regrasSuporte.pedirRodada(this.db);
    await this.anotar(`${quem.nome} tirou um telefone da equipe do suporte`);
    return { ok: true };
  }

  private anotar(mensagem: string, detalhes?: unknown) {
    return logs.gravar(this.db, [
      { nivel: 'info', origem: 'suporte.regras', mensagem, detalhes, enviado_por: 'painel' },
    ]);
  }

  // ---------------- Rotina do grok-servidor ----------------

  /** Tudo que a rotina precisa: se deve rodar agora, as regras, a equipe e o que já existe. */
  async entradaDaRotina() {
    const [entrada, regras, estado] = await Promise.all([
      suporte.entradaDaRotina(this.db),
      regrasSuporte.regras(this.db),
      suporte.estadoRotinas(this.db),
    ]);
    return {
      ...entrada,
      regras,
      pular: motivoParaPular(regras.rotina, {
        agora: new Date(),
        ultima: estado.ultima_foto,
        pedido: estado.pedido_em,
      }),
    };
  }

  async gravarFoto(f: FotoConversas) {
    await this.db.transaction().execute(async (trx) => {
      await suporte.gravarFoto(trx, f.conversas);
      await regrasSuporte.gravarParticipantes(
        trx,
        f.participantes.flatMap((p) => {
          const telefone = normalizarTelefone(p.telefone);
          return telefone ? [{ telefone, conversa_ref: p.conversa_ref, nome: p.nome }] : [];
        }),
      );
    });
  }

  // ---------------- Sem resposta ----------------

  async semResposta() {
    const [r, regras] = await Promise.all([suporte.semResposta(this.db), regrasSuporte.regras(this.db)]);
    return {
      ...r,
      conversas: r.conversas.map((c) => ({ ...c, link: linkDaConversa(c.link, regras.links.chatwoot) })),
      encerradas: r.encerradas.map((c) => ({ ...c, link: linkDaConversa(c.link, regras.links.chatwoot) })),
      rotina_parada: rotinaParada(regras.rotina, new Date(), r.atualizado_em),
      rotina_pausada: !regras.rotina.ativa,
    };
  }

  async dispensarConversa(ref: string, quem: Chamador) {
    if (!(await suporte.dispensarConversa(this.db, ref, quem.nome)))
      throw new NotFoundException({ erro: 'conversa_inexistente' });
    return { ok: true };
  }

  /** "Virar demanda": já nasce com quem clicou como dono. */
  async conversaViraDemanda(ref: string, quem: Chamador) {
    const c = await suporte.conversa(this.db, ref);
    if (!c) throw new NotFoundException({ erro: 'conversa_inexistente' });
    const texto = c.trecho?.trim() || `Conversa sem resposta: ${c.nome ?? ref}`;
    const quando = new Date(c.esperando_desde ?? c.ultima_em).toISOString();
    const criada = await this.criarDemanda(
      {
        titulo: tituloDoTrecho(texto),
        descricao: null,
        origem: 'whatsapp',
        origem_ref: `chatwoot:${ref}:${c.ultima_msg_ref}`,
        origem_link: c.link,
        prioridade: 'media',
        empresa_id: c.empresa_id,
        solicitante: c.autor,
        dono_id: quem.conta?.id ?? null,
        ticket_chave: null,
        prazo_em: null,
        assunto: null,
        assunto_rotulo: null,
        conversa_ref: ref,
        contexto: {
          resumo: null,
          proximo_passo: null,
          problema: null,
          como_replicar: null,
          evidencias: null,
          observacoes: null,
          tipo_sugerido: null,
          trechos: c.trecho ? [{ quando, autor: c.autor, lado: 'cliente', texto: c.trecho }] : [],
        },
      },
      quem,
    );
    // por enquanto só tem uma mensagem: o Grok lê a conversa e escreve o contexto
    if (criada.id && !criada.duplicada) await this.enfileirarContexto(criada.id);
    return criada;
  }

  // ---------------- Problema em massa ----------------

  /** Mexe no problema e nas demandas abertas dele de uma vez. */
  async atualizarMassa(id: string, m: AtualizacaoMassa, quem: Chamador) {
    const p = await this.db.transaction().execute(async (trx) => {
      const atual = await suporte.massaCrua(trx, id);
      if (!atual) throw new NotFoundException({ erro: 'problema_inexistente' });
      if (m.dono_id && !(await suporte.nomeConta(trx, m.dono_id)))
        throw new BadRequestException({ erro: 'dono_inexistente' });
      const mudou = m.status !== undefined && m.status !== atual.status;
      if (mudou && m.status === 'aberto') {
        await suporte.travarAssunto(trx, atual.assunto);
        if (await suporte.massaAberta(trx, atual.assunto))
          throw new ConflictException({ erro: 'ja_existe_um_problema_aberto_deste_assunto' });
      }
      const vinculo = m.vinculado_a ? await this.principalPara(trx, atual, m.vinculado_a) : m.vinculado_a;
      // reaberto ou descartado, volta a andar sozinho; descartado também solta quem apontava para ele
      const soltar = mudou && m.status !== 'arquivado';
      if (mudou && m.status === 'descartado') await suporte.passarVinculos(trx, id, null);
      const campos = {
        ...(soltar ? { vinculado_a: null } : vinculo !== undefined ? { vinculado_a: vinculo } : {}),
        ...(m.dsmm_chave !== undefined ? { dsmm_chave: m.dsmm_chave } : {}),
        ...(m.dono_id !== undefined ? { dono_id: m.dono_id } : {}),
        ...(m.observacao !== undefined ? { observacao: m.observacao } : {}),
        ...(mudou
          ? {
              status: m.status,
              resolvido_em: m.status === 'aberto' ? null : new Date(),
              resolvido_por: m.status === 'aberto' ? null : quem.nome,
            }
          : {}),
      };
      const novo = Object.keys(campos).length ? await suporte.atualizarMassa(trx, id, campos) : atual;
      // o que chegou hoje deste assunto e ainda está solto já entra no principal
      if (vinculo) await avaliarMassa(trx, atual.assunto);
      return novo;
    });
    for (const d of await suporte.demandasDaMassa(this.db, id)) {
      const mudanca: AtualizacaoDemanda = {
        ...(m.dono_id && !d.dono_id ? { dono_id: m.dono_id } : {}),
        ...(m.dsmm_chave !== undefined
          ? {
              dsmm_chave: m.dsmm_chave,
              ...(m.dsmm_chave && d.status === 'triagem' ? { status: 'aguardando_dev' as const } : {}),
            }
          : {}),
        ...(m.concluir_demandas ? { status: 'concluida' as const } : {}),
      };
      if (Object.keys(mudanca).length) await this.atualizarDemanda(d.id, mudanca, quem);
    }
    return p;
  }

  /** Confere o alvo e devolve o principal dele, para o vínculo ter sempre um nível só. */
  private async principalPara(
    trx: Banco,
    atual: { id: string; status: string; assunto: string },
    alvoId: string,
  ): Promise<string> {
    if (atual.status !== 'arquivado')
      throw new ConflictException({ erro: 'so_um_problema_arquivado_pode_ser_vinculado' });
    await suporte.travarAssunto(trx, atual.assunto);
    let alvo = await suporte.massaCrua(trx, alvoId);
    if (alvo?.vinculado_a) alvo = await suporte.massaCrua(trx, alvo.vinculado_a);
    if (!alvo) throw new NotFoundException({ erro: 'problema_inexistente' });
    if (alvo.id === atual.id) throw new ConflictException({ erro: 'os_dois_ja_estao_vinculados' });
    if (alvo.status === 'descartado')
      throw new ConflictException({ erro: 'problema_descartado_nao_recebe_vinculo' });
    await suporte.passarVinculos(trx, atual.id, alvo.id);
    return alvo.id;
  }

  async rascunhoDsmmMassa(id: string) {
    const p = await suporte.massaCrua(this.db, id);
    if (!p) throw new NotFoundException({ erro: 'problema_inexistente' });
    const demandas = await suporte.demandasParaDsmm(this.db, id);
    const parecidas = await suporte.dsmmsParecidas(this.db, p.rotulo);
    return {
      jira_configurado: this.jira.configurado,
      rascunho: rascunhoDsmmMassa({
        rotulo: p.rotulo,
        demandas: demandas.map((d) => ({ ...d, contexto: d.contexto as ContextoDemanda | null })),
      }),
      parecidas: parecidas.filter((x) => x.chave !== p.dsmm_chave),
      tickets: [],
    };
  }

  /** Uma DSMM para todos os clientes do problema. Travado até o Jira responder: clique duplo não abre duas. */
  async abrirDsmmMassa(id: string, dados: NovaDsmm, quem: Chamador) {
    if (!quem.conta) throw new BadRequestException({ erro: 'so_pessoa_abre_dsmm' });
    if (!this.jira.configurado) throw new ServiceUnavailableException({ erro: 'jira_nao_configurado' });
    const { chave, sups } = await this.db.transaction().execute(async (trx) => {
      const p = await suporte.massaCrua(trx, id);
      if (!p) throw new NotFoundException({ erro: 'problema_inexistente' });
      if (p.dsmm_chave) throw new ConflictException({ erro: `problema_ja_ligado_a_${p.dsmm_chave}` });
      const demandas = await suporte.demandasParaDsmm(trx, id);
      const clientes = [...new Set(demandas.map((d) => d.customer_id).filter((c): c is string => !!c))];
      let chave: string;
      try {
        // o campo Cliente do Jira aceita um só: com vários, eles vão no texto
        chave = await this.jira.criarDsmm(
          dados,
          quem.nome,
          clientes.length === 1 ? (clientes[0] ?? null) : null,
        );
      } catch (e) {
        if (e instanceof ErroJira) throw new BadGatewayException({ erro: `Jira: ${e.message}` });
        throw e;
      }
      await suporte.atualizarMassa(trx, id, {
        dsmm_chave: chave,
        dono_id: p.dono_id ?? quem.conta?.id ?? null,
      });
      return { chave, sups: [...new Set(demandas.flatMap((d) => d.ticket_chave ?? []))] };
    });
    // a DSMM já existe: falha daqui em diante não pode desfazer nada
    const falhas: string[] = [];
    for (const sup of sups) await this.jira.ligar(chave, sup).catch(() => falhas.push(sup));
    await this.atualizarMassa(id, { dsmm_chave: chave }, quem);
    if (falhas.length)
      await logs.gravar(this.db, [
        {
          nivel: 'aviso',
          origem: 'suporte.dsmm',
          mensagem: `${chave} aberta, mas não consegui ligar a ${falhas.join(', ')}: ligue pelo Jira`,
          enviado_por: 'painel',
        },
      ]);
    return { chave };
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
