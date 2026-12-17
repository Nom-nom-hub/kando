import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: {
    timeout: 8_000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: [
    {
      command: 'npm run dev -- --host 127.0.0.1',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      // Local test update feed for the admin update notice tests.
      command: 'node scripts/serve-update-feed.mjs e2e/fixtures/updates.json 18888',
      url: 'http://127.0.0.1:18888/updates.json',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      // Team tests run against the real Go server with the built web app.
      command:
        'npm run build && npm run sync:web && (cd server && go build -o kando .) && rm -rf /tmp/kando-e2e-data && KANDO_WEB_DIR=dist KANDO_UPDATE_FEED=http://127.0.0.1:18888/updates.json ./server/kando serve --port 8080 --data-dir /tmp/kando-e2e-data',
      url: 'http://127.0.0.1:8080/api/health',
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
