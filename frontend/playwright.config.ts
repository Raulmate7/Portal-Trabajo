import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PLAYWRIGHT_PORT || 3100);
const baseURL = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${port}`;
const useSystemChrome = !process.env.CI && fs.existsSync('/usr/bin/google-chrome');

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(useSystemChrome ? { channel: 'chrome' } : {}),
      },
    },
  ],
  webServer: {
    command: `npx next start -H 127.0.0.1 -p ${port}`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      ...process.env,
      DB_PROXY_URL: '',
      DB_PROXY_TOKEN: '',
      DATABASE_URL: process.env.E2E_DATABASE_URL || 'mysql://e2e:e2e@127.0.0.1:3999/portal_e2e',
      REDIS_URL: '',
      AUTH_SECRET: process.env.AUTH_SECRET || 'e2e-test-auth-secret-32-chars-minimum-key',
      ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET || 'e2e-test-admin-secret-32-chars-min',
      NEXT_PUBLIC_SITE_URL: baseURL,
    },
  },
});
