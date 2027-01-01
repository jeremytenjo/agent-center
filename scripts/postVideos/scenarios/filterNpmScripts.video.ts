import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const PACKAGE_JSON = JSON.stringify(
  {
    name: 'storefront',
    private: true,
    scripts: {
      build: 'echo "Built storefront bundle"',
      'build:analyze': 'echo "Analyzed storefront bundle"',
      'db:migrate': 'echo "Applied storefront migrations"',
      'db:seed': 'echo "Seeded demo catalog"',
      dev: 'echo "Started storefront dev server"',
      format: 'echo "Formatted source files"',
      lint: 'echo "Lint passed with 0 warnings"',
      preview: 'echo "Preview ready"',
      test: 'echo "All 24 storefront tests passed"',
      'test:e2e': 'echo "All 8 storefront e2e specs passed"',
      'test:unit': 'echo "All 16 storefront unit tests passed"',
      typecheck: 'echo "Typecheck clean"',
    },
  },
  null,
  2,
)

test('filter NPM scripts in the workspace list', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'package.json': PACKAGE_JSON,
    },
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-31-filter-npm-scripts-in-workspace-list',
      fileName: 'raw-filter-npm-scripts.mp4',
      setup: async ({ page }) => {
        await page.keyboard.press('Alt+KeyA')
        await page.getByRole('textbox', { name: 'Filter npm scripts' }).waitFor({
          timeout: 15_000,
        })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1300)

        // Beat 1: type "test" into the filter input to narrow the scripts list.
        const filter = page.getByRole('textbox', { name: 'Filter npm scripts' })
        await demo.click(filter)
        await demo.type('test')
        await demo.pause(1400)

        // Beat 2: press Enter to run the top matching script.
        await demo.press('Enter')
        await demo.pause(1600)

        // Beat 3: reopen with Alt+A, filter by "lint", then clear with Escape.
        await demo.press('Alt+KeyA')
        await filter.waitFor({ timeout: 10_000 })
        await demo.click(filter)
        await demo.type('lint')
        await demo.pause(1300)
        await demo.press('Escape')
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
  }
})
