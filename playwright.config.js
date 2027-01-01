import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  testMatch: '**/*.spec.js',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 30_000,
  reporter: [['list']],
  // Text/DOM checks only; do not capture application screenshots, video, or traces.
  use: { baseURL: 'http://127.0.0.1:4317', browserName: 'chromium', trace: 'off', screenshot: 'off', video: 'off' },
  webServer: {
    command: 'node tests/browser/server.js',
    url: 'http://127.0.0.1:4317',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});