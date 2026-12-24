import type { RegraSaude } from '../tipos';
import { regraAjusteManual } from './ajuste-manual';
import { regraAtritos } from './atritos';
import { regraDsmm } from './dsmm';
import { regraElogios } from './elogios';
import { regraEntregas } from './entregas';
import { regraPrimeiraResposta } from './primeira-resposta';
import { regraPrimeiraRespostaJira } from './primeira-resposta-jira';
import { regraQuedaUso } from './queda-uso';
import { regraReaberturas } from './reaberturas';
import { regraRegistradora } from './registradora';
import { regraSupParado } from './sup-parado';
import { regraTicketsAbertos } from './tickets-abertos';
import { regraVolume } from './volume';

/**
 * Registro das regras ativas. Para criar uma regra nova:
 * 1. crie um arquivo nesta pasta implementando `RegraSaude`;
 * 2. adicione os parâmetros em `ConfigScore` e `CONFIG_PADRAO` (e suba a versão);
 * 3. registre aqui e escreva o teste.
 */
export const REGRAS: readonly RegraSaude[] = [
  regraTicketsAbertos,
  regraSupParado,
  regraVolume,
  regraAtritos,
  regraReaberturas,
  regraPrimeiraResposta,
  regraPrimeiraRespostaJira,
  regraDsmm,
  regraEntregas,
  regraElogios,
  regraQuedaUso,
  regraRegistradora,
  regraAjusteManual,
];

export {
  regraAjusteManual,
  regraAtritos,
  regraDsmm,
  regraElogios,
  regraEntregas,
  regraPrimeiraResposta,
  regraPrimeiraRespostaJira,
  regraSupParado,
  regraQuedaUso,
  regraReaberturas,
  regraRegistradora,
  regraTicketsAbertos,
  regraVolume,
};
