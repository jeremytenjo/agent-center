import { defineConfig } from '@playwright/test'

/**
 * Records Content Studio post videos from the real desktop app: each scenario
 * launches Agent Center on a temporary project (as the e2e specs do), drives it,
 * and writes an MP4 over a macOS wallpaper. Run one with
 * `npm run post-video -- <scenario>`; see docs/post-videos.md.
 */
export default defineConfig({
  testDir: 'scenarios',
  testMatch: '**/*.video.ts',
  globalSetup: '../../e2e/globalSetup/globalSetup.ts',
  workers: 1,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  // A step that cannot find its element fails with a screenshot instead of hanging.
  use: { actionTimeout: 30_000 },
  reporter: 'list',
  outputDir: '../../test-results/post-videos',
})
