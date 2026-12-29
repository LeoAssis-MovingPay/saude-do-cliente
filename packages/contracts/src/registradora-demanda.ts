import type { ContextoDemanda, PrioridadeDemanda } from './suporte';
import type { CredencialRegistradora } from './uso';

/** Arranjos de pagamento da registradora, do jeito que o time fala. Código desconhecido aparece como veio. */
const ARRANJOS: Record<string, string> = {
  MCC: 'Mastercard crédito',
  MCD: 'Mastercard débito',
  VCC: 'Visa crédito',
  VCD: 'Visa débito',
  ECC: 'Elo crédito',
  ECD: 'Elo débito',
  ACC: 'Amex crédito',
  HCC: 'Hipercard crédito',
  CBC: 'Cabal crédito',
  CBD: 'Cabal débito',
};
export const nomeArranjo = (c: string) => ARRANJOS[c] ?? c;

export const ACAO_CREDENCIAL: Record<Exclude<CredencialRegistradora, 'ok'>, string> = {
  recusada: 'Conferir e trocar a credencial do cliente na registradora e depois reenviar as URs paradas',
  sem_token: 'Gerar o token do cliente na registradora e depois reenviar as URs paradas',
};

export interface DadosDemandaRegistradora {
  empresa: { nome: string; customer_id: string | null };
  registradoras: string[];
  credencial: CredencialRegistradora;
  critico: string | null;
  nota: number | null;
  urs: number;
  paradas: number;
  paradasPct: number | null;
  parcelas: number | null;
  parcelasComUr: number | null;
  coberturaPct: number | null;
  ultima_ur: string | Date | null;
  lido_em: string | Date;
  de: string;
  ate: string;
  motivos: {
    codigo: string;
    texto: string;
    acao: string;
    urs: number;
    desde: string;
    lojas: number | null;
    maior: number | null;
    http: number[];
  }[];
  bandeiras: { nome: string; urs: number; paradas: number }[];
  dias: { dia: string; urs: number; aceitas: number }[];
  referencias: string[];
}

const n = (v: number) => v.toLocaleString('pt-BR');
const pct = (v: number | null) =>
  v == null ? 'não lido' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const dia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const hora = (d: string | Date) =>
  new Date(d).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  });

/** Lista as URs paradas direto no MongoDB. As lojas (com documento) só aparecem lá, nunca no painel. */
export function consultaDasParadas(referencia: string, de: string): string {
  return [
    'db.Transmission.find(',
    `  { customerReference: "${referencia}", operationType: "Receivable",`,
    `    status: { $ne: "success" }, createdAt: { $gte: ISODate("${de}T03:00:00Z") } },`,
    '  { operationReference: 1, status: 1, lastReason: 1, "response.status": 1, createdAt: 1 }',
    ').sort({ createdAt: -1 }).limit(100)',
  ].join('\n');
}

/** A demanda já preenchida com o que a tela de URs sabe. A pessoa revisa antes de criar. */
export function demandaDaRegistradora(r: DadosDemandaRegistradora): {
  titulo: string;
  descricao: string;
  prioridade: PrioridadeDemanda;
  assunto: string;
  assunto_rotulo: string;
  contexto: ContextoDemanda;
} {
  const nome = r.registradoras.join(' e ');
  const principal = r.motivos[0];
  const causa =
    r.credencial === 'recusada'
      ? { codigo: 'credencial-recusada', texto: 'Credencial recusada', acao: ACAO_CREDENCIAL.recusada }
      : r.credencial === 'sem_token'
        ? { codigo: 'sem-token', texto: 'Cliente sem token ativo', acao: ACAO_CREDENCIAL.sem_token }
        : principal
          ? { codigo: principal.codigo, texto: principal.texto, acao: principal.acao }
          : {
              codigo: 'sem-ur',
              texto: r.critico ?? 'URs a conferir',
              acao: 'Conferir se as URs estão sendo geradas',
            };
  const primeiroRuim = r.dias.find((d) => d.urs > d.aceitas)?.dia;
  const ultimoBom = [...r.dias].reverse().find((d) => d.aceitas > 0)?.dia;
  const motivos = r.motivos.map((m) => {
    const lojas =
      m.lojas == null
        ? ''
        : `, em ${n(m.lojas)} ${m.lojas === 1 ? 'loja' : 'lojas'}${m.maior && m.lojas > 1 ? ` (a mais atingida tem ${n(m.maior)})` : ''}`;
    const http = m.http.length ? `, HTTP ${m.http.join(' e ')}` : '';
    return `- ${m.texto}: ${n(m.urs)} URs desde ${dia(m.desde)}${lojas}${http}. ${m.acao}.`;
  });
  const bandeiras = r.bandeiras
    .filter((b) => b.paradas > 0)
    .map((b) => `- ${b.nome}: ${n(b.paradas)} paradas de ${n(b.urs)}`);
  const porDia = r.dias
    .filter((d) => d.urs > 0)
    .slice(-10)
    .map(
      (d) =>
        `- ${dia(d.dia)}: ${n(d.urs)} enviadas, ${n(d.aceitas)} aceitas, ${n(d.urs - d.aceitas)} paradas`,
    );
  const cabecalho = [
    `Cliente: ${r.empresa.nome}${r.empresa.customer_id ? ` (${r.empresa.customer_id})` : ''} · ${nome}`,
    `Período: ${dia(r.de)} a ${dia(r.ate)} · lido em ${hora(r.lido_em)}`,
    `URs paradas: ${n(r.paradas)} de ${n(r.urs)} (${pct(r.paradasPct)})`,
    `Parcelas com UR: ${pct(r.coberturaPct)}${r.parcelas ? ` (${n(r.parcelasComUr ?? 0)} de ${n(r.parcelas)})` : ''}`,
    `Última UR criada: ${r.ultima_ur ? hora(r.ultima_ur) : 'não encontrada'}`,
    `Último dia com UR aceita: ${ultimoBom ? dia(ultimoBom) : 'nenhum no período'}`,
  ];
  const bloco = (titulo: string, linhas: string[]) =>
    linhas.length ? [`${titulo}:\n${linhas.join('\n')}`] : [];
  return {
    titulo: `Registradora (${nome}): ${causa.texto}${r.paradas ? `, ${n(r.paradas)} URs paradas` : ''}`.slice(
      0,
      200,
    ),
    descricao: [cabecalho.join('\n'), ...bloco('Por que pararam', motivos)].join('\n\n').slice(0, 5000),
    prioridade: r.critico ? 'critica' : 'alta',
    assunto: `registradora-${causa.codigo}`,
    assunto_rotulo: `Registradora: ${causa.texto}`,
    contexto: {
      resumo: `${r.critico ?? causa.texto}. ${n(r.paradas)} de ${n(r.urs)} URs não chegaram à ${nome}${
        primeiroRuim ? `, a primeira em ${dia(primeiroRuim)}` : ''
      }.`,
      proximo_passo: `${causa.acao}.`,
      problema: `As URs do cliente não estão chegando à ${nome}. ${r.critico ?? causa.texto}.`,
      como_replicar: r.referencias.length
        ? `Listar as URs paradas no MongoDB (banco registradora):\n${r.referencias.map((x) => consultaDasParadas(x, r.de)).join('\n\n')}`.slice(
            0,
            4000,
          )
        : null,
      evidencias: [
        ...bloco('Por motivo', motivos),
        ...bloco('Por bandeira', bandeiras),
        ...bloco('Por dia', porDia),
      ]
        .join('\n\n')
        .slice(0, 4000),
      observacoes: null,
      tipo_sugerido: 'bug',
      trechos: [],
    },
  };
}
