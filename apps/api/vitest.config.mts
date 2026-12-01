import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC para os decorators do Nest funcionarem nos testes.
export default defineConfig({ plugins: [swc.vite()], test: { include: ['src/**/*.test.ts'] } });
