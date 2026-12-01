import type { RegraSaude } from '../tipos';
import { regraAjusteManual } from './ajuste-manual';
import { regraAtritos } from './atritos';
import { regraDsmm } from './dsmm';
import { regraPrimeiraResposta } from './primeira-resposta';
import { regraReaberturas } from './reaberturas';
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
  regraVolume,
  regraAtritos,
  regraReaberturas,
  regraPrimeiraResposta,
  regraDsmm,
  regraAjusteManual,
];

export {
  regraAjusteManual,
  regraAtritos,
  regraDsmm,
  regraPrimeiraResposta,
  regraReaberturas,
  regraTicketsAbertos,
  regraVolume,
};
