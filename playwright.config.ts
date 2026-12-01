import { defineConfig } from '@playwright/test'

/**
 * End-to-end tests drive the real desktop app (Electron) on temporary
 * projects. Each test launches its own app, so they run one at a time.
 *
 * - `app` (`npm run test:e2e`) launches the app from this checkout's source.
 * - `smoke` (`npm run test:smoke`) builds a host snapshot of HEAD and launches
 *   it the way `npm run desktop` ships it. It is slower, so it runs on its own.
 */
export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/globalSetup/globalSetup.ts',
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  outputDir: 'test-results/e2e',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'app', testMatch: '**/*.spec.ts', testIgnore: 'smoke/**' },
    { name: 'smoke', testMatch: 'smoke/**/*.spec.ts' },
  ],
})
