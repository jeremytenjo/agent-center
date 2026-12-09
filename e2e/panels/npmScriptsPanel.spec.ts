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
    // The script's own terminal, the one that ran it.
    const output = window.locator('.xterm-rows').filter({ hasText: 'npm run greet' })
    await expect(output).toContainText('> greet')
    await expect(output).toContainText('hello-from-script')
    // The shell stays open at a prompt instead of the session ending, so the
    // output stays where it was printed and no restart is offered.
    await expect(window.getByRole('button', { name: 'Restart terminal' })).toHaveCount(0)
    await expect(window.getByRole('textbox', { name: 'Terminal input' })).toBeVisible()
    // The run ended: the script is listed as ready to run again, not running.
    await window.getByRole('tab', { name: 'NPM Scripts', exact: true }).click()
    await expect(window.getByRole('button', { name: 'Run greet' })).toBeVisible()
    await expect(window.getByRole('button', { name: 'Open greet terminal' })).toHaveCount(
      0,
    )
  })
})
