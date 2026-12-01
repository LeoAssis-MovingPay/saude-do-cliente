import { createHash, randomBytes } from 'node:crypto';

/**
 * Gera um token de serviço. Entregue o TOKEN a quem vai chamar a API (ex.: Grok)
 * e coloque só o SHA256 na variável API_TOKENS.
 * Uso: pnpm --filter @saude/api token:novo -- grok ingest:write,sugestoes:write,saude:read,acoes:write
 */
const [nome = 'novo', escopos = 'saude:read'] = process.argv.slice(2).filter((a) => a !== '--');
const token = randomBytes(32).toString('base64url');
const sha256 = createHash('sha256').update(token).digest('hex');
console.log(`TOKEN (mostrar uma vez): ${token}`);
console.log('Entrada para API_TOKENS:');
console.log(JSON.stringify({ nome, sha256, escopos: escopos.split(',') }));
