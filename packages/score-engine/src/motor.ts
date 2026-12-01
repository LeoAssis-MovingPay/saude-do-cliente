import type { Faixa } from '@saude/contracts';
import { CONFIG_PADRAO } from './config-padrao';
import { REGRAS } from './regras';
import type { ComponenteCalculado, ConfigScore, RegraSaude, ResultadoSaude, SinaisSaude } from './tipos';

export function faixaDoScore(score: number, config: ConfigScore = CONFIG_PADRAO): Faixa {
  if (score < config.faixas.atencao) return 'risco';
  if (score < config.faixas.saudavel) return 'atencao';
  return 'saudavel';
}

/**
 * Score = 100 − soma das penalidades. Cada regra é arredondada e limitada ao seu máximo
 * antes de somar, para nenhum sinal sozinho derrubar o score inteiro.
 */
export function calcularSaude(
  sinais: SinaisSaude,
  config: ConfigScore = CONFIG_PADRAO,
  regras: readonly RegraSaude[] = REGRAS,
): ResultadoSaude {
  const componentes: ComponenteCalculado[] = [];
  for (const regra of regras) {
    const r = regra.avaliar(sinais, config);
    if (!r) continue;
    const maximo = regra.maximo(config);
    const pontos = Math.max(-maximo, Math.min(maximo, Math.round(r.pontos)));
    if (pontos === 0) continue;
    componentes.push({ regra: regra.id, fonte: regra.fonte, texto: r.texto, pontos, maximo });
  }
  componentes.sort((a, b) => b.pontos - a.pontos);
  const penalidade = componentes.reduce((soma, c) => soma + c.pontos, 0);
  const score = Math.max(0, Math.min(100, 100 - penalidade));
  return { score, faixa: faixaDoScore(score, config), componentes, versaoRegras: config.versao };
}
