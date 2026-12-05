import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: { '~': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['tests/physics/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    environment: 'node',
    // Monte Carlo physics tests run multi-second ensembles and hit Vitest's 5 s default on CI runners.
    testTimeout: 60_000,
  },
});
