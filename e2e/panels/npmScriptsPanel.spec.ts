import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

test.describe('NPM Scripts panel', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    launched = (
      await launchApp({
        files: {
          'package.json': JSON.stringify({
            name: 'e2e-project',
            private: true,
            scripts: {
              dev: 'node -e ""',
              greet: 'echo hello-from-script',
              'lint:types': 'echo types',
            },
          }),
        },
      })
    ).launched
    await launched.window.getByRole('tab', { name: 'NPM Scripts', exact: true }).click()
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test("lists the project's scripts and filters them", async () => {
    const window = launched.window
    const list = window.getByRole('list', { name: 'NPM scripts' })
    await expect(list.getByRole('button', { name: /^Run / })).toHaveCount(3)
    await window.getByRole('textbox', { name: 'Filter npm scripts' }).fill('gre')
    await expect(list.getByRole('button', { name: /^Run / })).toHaveCount(1)
    await expect(list.getByRole('button', { name: 'Run greet' })).toBeVisible()
  })

  test('runs a script in its own terminal tab and shows what it printed', async () => {
    const window = launched.window
    await window.getByRole('button', { name: 'Run greet' }).click()
    await expect(window.getByRole('tab', { name: 'greet' })).toBeVisible()
    // The script ends, and the tab keeps a readable copy of its output.
    const ended = window
      .getByRole('alert')
      .filter({ has: window.getByRole('button', { name: 'Restart terminal' }) })
    await expect(ended).toContainText('hello-from-script')
    await expect(ended).toContainText('> greet')
    // Escape-sequence leftovers and shell redraws, which a plain strip leaves behind.
    await expect(ended).not.toContainText('(B')
    await expect(ended).not.toContainText('exitnpm')
  })
})
