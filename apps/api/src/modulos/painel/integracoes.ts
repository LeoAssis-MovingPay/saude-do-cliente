/**
 * Luzes da tela Logs: uma por coisa que alimenta o painel. O menu mostra só o resumo delas.
 * verde = chegando normalmente · amarelo = chegou com erro ou está atrasado · vermelho = parou (ou nunca chegou)
 * · cinza = desligado de propósito.
 */
export type Luz = 'verde' | 'amarelo' | 'vermelho' | 'cinza';

export interface Integracao {
  id: string;
  nome: string;
  /** O que é, em uma frase. */
  descricao: string;
  luz: Luz;
  /** Por que está nessa cor. */
  motivo: string;
  ultimo: string | null;
}

const H = 3_600_000;
const horas = (ms: number) => {
  const h = Math.round(ms / H);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} dias`;
};

export interface Conexao {
  ok: boolean;
  latencia_ms: number | null;
  erro: string | null;
  desde: Date;
  verificado_em: Date;
  dados_em: Date | null;
}

export interface EntradaIntegracoes {
  agora: Date;
  /** MySQL e MongoDB, verificados pelo grok-servidor. */
  conexoes: Map<string, Conexao>;
  lotes: Map<string, { ultimo: Date; rejeitados_24h: number; lotes_24h: number }>;
  tpv: { ultimo: Date | null; mes: string | null };
  /** Último mês fechado (YYYY-MM) e o dia do mês hoje. */
  mesFechado: string;
  diaDoMes: number;
  mesAnterior: string;
  ciclo: { status: string; iniciado_em: Date; erro: string | null; simulado: boolean } | null;
  syncAtivo: boolean;
}

function lote(e: EntradaIntegracoes, fonte: string, nome: string, descricao: string): Integracao {
  const l = e.lotes.get(fonte);
  if (!l)
    return {
      id: fonte,
      nome,
      descricao,
      luz: 'vermelho',
      motivo: 'Nenhum lote chegou até hoje.',
      ultimo: null,
    };
  const idade = e.agora.getTime() - new Date(l.ultimo).getTime();
  const base = { id: fonte, nome, descricao, ultimo: new Date(l.ultimo).toISOString() };
  // até 30 h é o ritmo normal (um envio por dia); depois de 80 h (mais que um fim de semana) parou
  if (idade > 80 * H)
    return { ...base, luz: 'vermelho', motivo: `Parou: o último lote chegou há ${horas(idade)}.` };
  if (idade > 30 * H)
    return {
      ...base,
      luz: 'amarelo',
      motivo: `Atrasado: o último lote chegou há ${horas(idade)} (o normal é todo dia).`,
    };
  if (l.rejeitados_24h > 0)
    return {
      ...base,
      luz: 'amarelo',
      motivo: `Chegando, mas ${l.rejeitados_24h} ${l.rejeitados_24h === 1 ? 'item foi rejeitado' : 'itens foram rejeitados'} nas últimas 24 h.`,
    };
  return { ...base, luz: 'verde', motivo: `Funcionando: último lote há ${horas(idade)}, sem rejeitados.` };
}

const MIN = 60_000;
const tempo = (ms: number) => (ms < 90 * MIN ? `${Math.max(1, Math.round(ms / MIN))} min` : horas(ms));

/** O painel não abre esses bancos: vale o que a verificação de 15 em 15 min do servidor contou. */
function conexao(e: EntradaIntegracoes, id: string, nome: string, descricao: string): Integracao {
  const c = e.conexoes.get(id);
  if (!c)
    return {
      id,
      nome,
      descricao,
      luz: 'cinza',
      motivo: 'Ainda não verificada: falta agendar a verificação no servidor.',
      ultimo: null,
    };
  const ha = (d: Date) => e.agora.getTime() - new Date(d).getTime();
  const base = { id, nome, descricao, ultimo: new Date(c.verificado_em).toISOString() };
  if (!c.ok)
    return {
      ...base,
      luz: 'vermelho',
      motivo: `Sem conexão há ${tempo(ha(c.desde))}: ${c.erro ?? 'motivo não informado'}.`,
    };
  const idade = ha(c.verificado_em);
  if (idade > 26 * H)
    return { ...base, luz: 'vermelho', motivo: `A verificação parou: a última foi há ${horas(idade)}.` };
  if (idade > 45 * MIN)
    return {
      ...base,
      luz: 'amarelo',
      motivo: `Conectou na última verificação, mas ela foi há ${tempo(idade)} (o normal é a cada 15 min).`,
    };
  const conectado = `Conectado${c.latencia_ms == null ? '' : ` em ${c.latencia_ms.toLocaleString('pt-BR')} ms`}`;
  if (!c.dados_em)
    return { ...base, luz: 'verde', motivo: `${conectado}. A rotina de uso ainda não trouxe dados.` };
  // roda de segunda a sábado: até 80 h cobre o domingo e um feriado
  if (ha(c.dados_em) > 80 * H)
    return {
      ...base,
      luz: 'amarelo',
      motivo: `${conectado}, mas a rotina não traz dados há ${horas(ha(c.dados_em))}.`,
    };
  return { ...base, luz: 'verde', motivo: `${conectado}. Últimos dados há ${tempo(ha(c.dados_em))}.` };
}

export function avaliarIntegracoes(e: EntradaIntegracoes): Integracao[] {
  const r: Integracao[] = [
    conexao(e, 'mysql', 'MySQL', 'Réplica do console (ebdb): transações e parcelas.'),
    conexao(e, 'mongodb', 'MongoDB', 'Banco da registradora: URs e envios.'),
    lote(e, 'whatsapp', 'WhatsApp', 'Mensagens e atendimentos dos grupos, enviados pelo Grok.'),
    lote(e, 'jira', 'Jira', 'Tickets SUP e DSMM e os vínculos entre eles, enviados pelo Grok.'),
  ];

  const tpvBase = {
    id: 'tpv',
    nome: 'TPV',
    descricao: 'Quanto cada empresa movimenta no console por mês (ebdb, via Grok).',
  };
  const t = e.tpv;
  if (!t.mes) r.push({ ...tpvBase, luz: 'vermelho', motivo: 'Nenhum TPV chegou até hoje.', ultimo: null });
  else {
    const ultimo = t.ultimo ? new Date(t.ultimo).toISOString() : null;
    if (t.mes >= e.mesFechado)
      r.push({ ...tpvBase, luz: 'verde', motivo: `Em dia: já tem o TPV de ${t.mes}.`, ultimo });
    else if (t.mes === e.mesAnterior && e.diaDoMes <= 10)
      r.push({
        ...tpvBase,
        luz: 'verde',
        motivo: `Em dia: o TPV de ${e.mesFechado} costuma chegar até o dia 10.`,
        ultimo,
      });
    else if (t.mes === e.mesAnterior)
      r.push({
        ...tpvBase,
        luz: 'amarelo',
        motivo: `Atrasado: falta o TPV de ${e.mesFechado}; o último é de ${t.mes}.`,
        ultimo,
      });
    else r.push({ ...tpvBase, luz: 'vermelho', motivo: `Parou: o último TPV é de ${t.mes}.`, ultimo });
  }

  const syncBase = {
    id: 'sync',
    nome: 'Sync agendado',
    descricao: 'Leitura automática às 14h e 18h direto das fontes, sem o Grok.',
  };
  const c = e.ciclo;
  if (!e.syncAtivo)
    r.push({
      ...syncBase,
      luz: 'cinza',
      motivo: 'Desligado (SYNC_ATIVO=false), aguardando o OK para ligar.',
      ultimo: c ? new Date(c.iniciado_em).toISOString() : null,
    });
  else if (!c)
    r.push({ ...syncBase, luz: 'vermelho', motivo: 'Ligado, mas nenhum ciclo rodou ainda.', ultimo: null });
  else {
    const idade = e.agora.getTime() - new Date(c.iniciado_em).getTime();
    const ultimo = new Date(c.iniciado_em).toISOString();
    if (idade > 26 * H)
      r.push({
        ...syncBase,
        luz: 'vermelho',
        motivo: `Parou: o último ciclo foi há ${horas(idade)}.`,
        ultimo,
      });
    else if (c.status === 'rodando') r.push({ ...syncBase, luz: 'verde', motivo: 'Rodando agora.', ultimo });
    else if (c.status === 'ok')
      r.push({
        ...syncBase,
        luz: 'verde',
        motivo: `Funcionando: último ciclo há ${horas(idade)}${c.simulado ? ' (simulação)' : ''}.`,
        ultimo,
      });
    else
      r.push({
        ...syncBase,
        luz: 'amarelo',
        motivo: `Último ciclo terminou como "${c.status}"${c.erro ? `: ${c.erro.slice(0, 120)}` : ''}.`,
        ultimo,
      });
  }
  return r;
}
