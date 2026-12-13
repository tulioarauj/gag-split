// Testes de ponta a ponta: o app (build "e2e", apontado para os emuladores) contra Auth, Firestore, Functions e Storage
// emulados. Rodar com: npm run test:e2e (sobe os emuladores e o app).
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // No emulador, a primeira execução de cada função sobe um processo novo (às vezes passa de 15 s).
  // Os testes esperam pelo efeito do servidor (saldo, membro novo), então a espera é longa.
  expect: { timeout: 45_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block', // o service worker do PWA não entra no meio dos testes
  },
  projects: [
    { name: 'celular', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npm run build -w @gagsplit/web -- --mode e2e && npm run preview -w @gagsplit/web -- --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
