import type { Integracao } from '../painel/integracoes';

const MIN = 60_000;
const tempo = (ms: number) => {
  const m = Math.round(ms / MIN);
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} dias`;
};

export interface EntradaRotinas {
  agora: Date;
  foto: Date | null;
  logDemandas: { nivel: string; mensagem: string; ocorrido_em: Date } | null;
  jiraConfigurado: boolean;
  dsmmLidaEm: Date | null;
  dsmmErro: string | null;
}

/** Luzes do modo Suporte: uma por rotina que o alimenta. Mesmas cores das fontes da Saúde. */
export function rotinasSuporte(e: EntradaRotinas): Integracao[] {
  const idade = (d: Date) => e.agora.getTime() - new Date(d).getTime();
  const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

  const demandas = {
    id: 'demandas',
    nome: 'WhatsApp',
    descricao: 'Rotina "demandas" do grok-servidor: lê o Chatwoot a cada 10 min (Sem resposta e Triagem).',
    ultimo: iso(e.foto),
  };
  // falha depois da última foto: a leitura falhou, ou foi bem e o Grok não. Foto mais nova = já se recuperou
  const falha = e.logDemandas && e.logDemandas.nivel !== 'info' ? e.logDemandas : null;
  const luzDemandas = ((): Pick<Integracao, 'luz' | 'motivo'> => {
    if (!e.foto)
      return falha
        ? { luz: 'vermelho', motivo: falha.mensagem }
        : { luz: 'cinza', motivo: 'Ainda não foi ligada no grok-servidor.' };
    if (idade(e.foto) > 30 * MIN)
      return {
        luz: 'vermelho',
        motivo: `Parou: a última leitura foi há ${tempo(idade(e.foto))} (o normal é a cada 10 min).`,
      };
    if (falha && idade(falha.ocorrido_em) <= idade(e.foto)) return { luz: 'amarelo', motivo: falha.mensagem };
    return { luz: 'verde', motivo: 'Lendo as conversas normalmente.' };
  })();

  const dsmm = {
    id: 'dsmm',
    nome: 'DSMM no Jira',
    descricao: 'O painel lê no Jira, a cada 5 min, o status das DSMMs que alguma demanda espera.',
    ultimo: iso(e.dsmmLidaEm),
  };
  const luzDsmm = ((): Pick<Integracao, 'luz' | 'motivo'> => {
    if (!e.jiraConfigurado)
      return {
        luz: 'cinza',
        motivo: 'Desligada: falta JIRA_EMAIL e JIRA_API_TOKEN no .env. O status só chega pelo lote do Grok.',
      };
    if (e.dsmmErro) {
      // o Jira respondeu há pouco: o problema é em alguma chave, não na conexão
      const respondeu = e.dsmmLidaEm && idade(e.dsmmLidaEm) <= 30 * MIN;
      return { luz: respondeu ? 'amarelo' : 'vermelho', motivo: e.dsmmErro };
    }
    if (!e.dsmmLidaEm) return { luz: 'amarelo', motivo: 'Ligada, aguardando a primeira leitura.' };
    if (idade(e.dsmmLidaEm) > 30 * MIN)
      return { luz: 'vermelho', motivo: `Parou: a última leitura foi há ${tempo(idade(e.dsmmLidaEm))}.` };
    return { luz: 'verde', motivo: 'Lendo o Jira normalmente.' };
  })();

  return [
    { ...demandas, ...luzDemandas },
    { ...dsmm, ...luzDsmm },
  ];
}
