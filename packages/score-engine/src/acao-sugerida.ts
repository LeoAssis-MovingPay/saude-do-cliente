import type { AcaoSugerida, Faixa, PrioridadeChatwoot } from '@saude/contracts';
import type { ComponenteCalculado } from './tipos';

export interface EntradaAcao {
  dia: string; // YYYY-MM-DD, America/Sao_Paulo
  empresa: {
    id: string;
    nome: string;
    score: number;
    faixa: Faixa;
    tendencia7d: number;
    componentes: ComponenteCalculado[];
    temCriticoAberto: boolean;
    temAtritoAltoAtivo: boolean;
  };
  usuario?: { score: number; faixa: Faixa; motivoPrincipal: string | null } | null;
  /** Já existe nota para esta empresa neste dia (chave registrada em `acoes`). */
  notaJaRegistrada: boolean;
}

const ORDEM_FAIXA: Record<Faixa, number> = { risco: 0, atencao: 1, saudavel: 2 };
const NOME_FAIXA: Record<Faixa, string> = { risco: 'Risco', atencao: 'Atenção', saudavel: 'Saudável' };
const ORDEM_PRIORIDADE: Record<PrioridadeChatwoot, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  urgent: 4,
};

/** Verdadeiro se `sugerida` é estritamente maior que `atual`. O Grok só aumenta prioridade. */
export function prioridadeMaior(sugerida: PrioridadeChatwoot, atual: PrioridadeChatwoot | null): boolean {
  return ORDEM_PRIORIDADE[sugerida] > ORDEM_PRIORIDADE[atual ?? 'none'];
}

/** O painel decide; o Grok executa. Esta função é a única fonte da regra de prioridade. */
export function sugerirAcao(e: EntradaAcao): AcaoSugerida {
  const { empresa, usuario } = e;
  const pior: Faixa =
    usuario && ORDEM_FAIXA[usuario.faixa] < ORDEM_FAIXA[empresa.faixa] ? usuario.faixa : empresa.faixa;

  let prioridade: PrioridadeChatwoot | null = null;
  let motivo: string | null = null;
  if (pior === 'risco' && (empresa.temCriticoAberto || empresa.temAtritoAltoAtivo)) {
    prioridade = 'urgent';
    motivo = empresa.temCriticoAberto
      ? 'Empresa em Risco com ticket crítico aberto'
      : 'Empresa em Risco com atrito alto ativo';
  } else if (pior === 'risco') {
    prioridade = 'high';
    motivo = 'Cliente em Risco';
  } else if (pior === 'atencao') {
    prioridade = 'medium';
    motivo = 'Cliente em Atenção';
  }

  const labels = [`saude-${pior}`];
  if (usuario?.motivoPrincipal) labels.push(usuario.motivoPrincipal);

  const chaveNota = `${empresa.id}:${e.dia}`;
  const gerarNota = pior !== 'saudavel' && !e.notaJaRegistrada;
  const abertura =
    empresa.tendencia7d < 0
      ? `Empresa em ${NOME_FAIXA[empresa.faixa]} (${empresa.score}), caiu ${Math.abs(empresa.tendencia7d)} na semana`
      : `Empresa em ${NOME_FAIXA[empresa.faixa]} (${empresa.score})`;
  const pontos = gerarNota ? [abertura, ...empresa.componentes.slice(0, 3).map((c) => c.texto)] : [];

  return {
    prioridade_chatwoot: prioridade,
    motivo_prioridade: motivo,
    atributos_contato: {
      saude_score: usuario?.score ?? empresa.score,
      saude_faixa: pior,
      empresa: empresa.nome,
      saude_empresa: empresa.score,
    },
    labels,
    nota: { gerar: gerarNota, chave: chaveNota, pontos },
  };
}
