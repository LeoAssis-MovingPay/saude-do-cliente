import type { FonteSync } from '@saude/contracts';
import type { Banco } from '@saude/db';
import { type Efeitos, efeitosVazios } from '@saude/ingestao';

export interface EntradaPasso {
  db: Banco;
  fuso: string;
  ciclo_id: string;
  simular: boolean;
  /** Ler a partir daqui (cursor da fonte menos a sobreposição); null = primeira rodada. */
  desde: Date | null;
  /** Telefones do suporte: mensagens deles são lado "suporte". */
  suporte: string[];
}

export interface ResultadoPasso {
  /** Números da rodada, sem dados de cliente (vão para sync_execucoes.contagens). */
  contagens: Record<string, number | string | boolean>;
  /** Pares de métrica e saúde a recalcular (só aplicados fora da simulação). */
  efeitos: Efeitos;
  /** Novo cursor da fonte; null = não avança (simulação ou nada lido). */
  cursor: Record<string, unknown> | null;
}

export type PassoFonte = (e: EntradaPasso) => Promise<ResultadoPasso>;

/**
 * Fase 0: os passos ainda não leem nada (fase 1 = Chatwoot, fase 2 = Jira). Ficam registrados para o
 * ciclo, o lock, o registro em sync_execucoes e a rota de status já funcionarem de ponta a ponta.
 */
const naoImplementado: PassoFonte = async () => ({
  contagens: { implementado: false },
  efeitos: efeitosVazios(),
  cursor: null,
});

export const PASSOS: Record<FonteSync, PassoFonte> = {
  chatwoot: naoImplementado,
  jira: naoImplementado,
};
