import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // usa o código-fonte dos contratos (mesmos tipos da API, sem build intermediário)
    alias: {
      '@saude/contracts': fileURLToPath(new URL('../../packages/contracts/src/index.ts', import.meta.url)),
      // a tela "Como o score funciona" usa os pesos e o motor de verdade (não uma cópia)
      '@saude/score-engine': fileURLToPath(
        new URL('../../packages/score-engine/src/index.ts', import.meta.url),
      ),
    },
  },
  server: { port: 5173, proxy: { '/api': process.env.API_URL ?? 'http://localhost:3000' } },
});
