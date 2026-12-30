import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const PACKAGE_JSON = JSON.stringify(
  {
    name: 'storefront',
    private: true,
    scripts: {
      build: 'echo "Built storefront bundle"',
      dev: 'echo "Started storefront dev server"',
      format: 'echo "Formatted source files"',
      lint: 'echo "Lint passed with 0 warnings"',
      preview: 'echo "Preview ready"',
      seed: 'echo "Seeded demo catalog"',
      test: 'echo "All 24 storefront tests passed"',
      typecheck: 'echo "Typecheck clean"',
    },
  },
  null,
  2,
)

test('recent NPM scripts float to the top', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'package.json': PACKAGE_JSON,
    },
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-28-recent-npm-scripts-sort-first',
      fileName: 'raw-recent-npm-scripts.mp4',
      setup: async ({ page }) => {
        // Open the NPM scripts picker via Alt+A so the alphabetical list is visible.
        await page.keyboard.press('Alt+KeyA')
        await page.getByRole('list', { name: 'NPM scripts' }).waitFor({ timeout: 15_000 })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1500)

        // Beat 1: run `typecheck` from the bottom of the alphabetical list.
        const typecheck = page.getByRole('button', { name: /^typecheck\./ }).first()
        await demo.click(typecheck)
        await demo.pause(1500)

        // Beat 2: reopen NPM scripts with Alt+A — `typecheck` is now at the top.
        await demo.press('Alt+KeyA')
        await page.getByRole('list', { name: 'NPM scripts' }).waitFor({ timeout: 10_000 })
        await demo.pause(1800)

        // Beat 3: run `lint` and reopen — `lint` floats above `typecheck`.
        const lint = page.getByRole('button', { name: /^lint\./ }).first()
        await demo.click(lint)
        await demo.pause(1400)
        await demo.press('Alt+KeyA')
        await page.getByRole('list', { name: 'NPM scripts' }).waitFor({ timeout: 10_000 })
        await demo.pause(2000)
      },
    })
  } finally {
    await launched.close()
  }
})
