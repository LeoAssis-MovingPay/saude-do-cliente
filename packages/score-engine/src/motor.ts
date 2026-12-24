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

/**
 * Sem nenhum sinal para medir: nenhuma mensagem nem ticket nos últimos 30 dias nem na base de 12 semanas,
 * nenhum ticket aberto, atrito, DSMM ou ajuste. Nesse caso o painel mostra "Sem dados" em vez de 100,
 * para não confundir "não sabemos" com "está tudo bem".
 */
export function semDados(s: SinaisSaude): boolean {
  return (
    s.volume.atual === 0 &&
    !s.volume.mediaBase &&
    s.ticketsAbertos.length === 0 &&
    s.reaberturas30d === 0 &&
    s.atritos.length === 0 &&
    s.dsmmBugs.length === 0 &&
    s.supParados.length === 0 &&
    s.entregas.length === 0 &&
    s.elogios.length === 0 &&
    s.primeiraRespostaJira.n === 0 &&
    !s.ajusteManual &&
    !s.registradoraCritica
  );
}
