import { defineConfig } from 'vitest/config';

// Testes das regras: rodam contra os emuladores do Firestore e do Storage (npm run test:rules, precisa de Java 21+)
export default defineConfig({
  test: { include: ['**/*.test.ts'], testTimeout: 20000, hookTimeout: 30000, fileParallelism: false },
});
