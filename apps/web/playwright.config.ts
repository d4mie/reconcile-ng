import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { baseURL: 'http://localhost:3123', viewport: { width: 1360, height: 900 } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } } }],
  webServer: { command: 'node scripts/serve.mjs', env: { PORT: '3123' }, url: 'http://localhost:3123', reuseExistingServer: false },
});
