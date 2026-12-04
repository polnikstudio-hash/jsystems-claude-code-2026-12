import { defineConfig, devices } from '@playwright/test';

/**
 * E2E on the real stack (ADR-000 D-09, AGENTS.md test table): real OpenRouter models and Jev,
 * no mocks, isolated database and uploads. Needs OPENROUTER_API_KEY in app/.env (Next.js loads it).
 */
const PORT = 3200;

export default defineConfig({
  testDir: './test/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'test/.tmp/e2e-report' }]],
  outputDir: 'test/.tmp/e2e-results',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'pl-PL',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `npx tsx test/e2e/prepare-db.ts && npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/api/meta`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      DATABASE_PATH: './test/.tmp/e2e.db',
      UPLOADS_DIR: './test/.tmp/e2e-uploads',
      NEXT_PUBLIC_PHASE2: '1',
    },
  },
});
