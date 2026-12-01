import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Em desenvolvimento, carrega o `.env` mais próximo (subindo pastas a partir de onde o comando roda).
 * Em contêiner não há `.env`: as variáveis vêm do docker compose. Nunca sobrescreve variáveis já definidas.
 */
export function carregarEnvLocal(inicio = process.cwd()): string | null {
  let pasta = inicio;
  for (let i = 0; i < 6; i++) {
    const arquivo = join(pasta, '.env');
    if (existsSync(arquivo)) {
      process.loadEnvFile(arquivo);
      return arquivo;
    }
    const acima = dirname(pasta);
    if (acima === pasta) break;
    pasta = acima;
  }
  return null;
}
