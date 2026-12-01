import { expect, test, type Locator } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

test.describe('Terminal panel', () => {
  let launched: LaunchedApp

  // The dock renders each terminal outside its tab panel; only the selected one is visible.
  const active = (): Locator =>
    launched.window.locator('.xterm').filter({ visible: true })
  const screen = (): Locator => active().locator('.xterm-rows')

  /** Types a command into the selected terminal tab's shell. */
  const run = async (props: { tab: string; command: string }) => {
    await expect(launched.window.getByRole('tab', { name: props.tab })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await active().click()
    await launched.window.keyboard.type(`${props.command}\n`)
  }

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('runs commands in the project folder', async () => {
    await launched.window.getByRole('tab', { name: 'Terminal', exact: true }).click()
    await expect(screen()).toContainText(launched.project.root.split('/').at(-1)!)
    await run({ tab: 'Terminal 1', command: 'echo "sum=$((40+2))" && pwd' })
    await expect(screen()).toContainText('sum=42')
    await expect(screen()).toContainText(launched.project.root)
  })

  test('the shell and its output survive a window reload', async () => {
    await run({ tab: 'Terminal 1', command: 'export E2E_KEPT=still-here' })
    await launched.window.reload()
    await launched.window.getByRole('tab', { name: 'Terminal', exact: true }).click()
    await expect(screen()).toContainText('sum=42')
    await run({ tab: 'Terminal 1', command: 'echo "kept=$E2E_KEPT"' })
    await expect(screen()).toContainText('kept=still-here')
  })

  test('a new terminal is a separate shell, and closing it removes the tab', async () => {
    const window = launched.window
    await window.getByRole('button', { name: 'New terminal' }).click()
    await expect(window.getByRole('tab', { name: /Terminal 2/ })).toBeVisible()
    await run({ tab: 'Terminal 2', command: 'echo "second=${E2E_KEPT:-unset}"' })
    await expect(screen()).toContainText('second=unset')

    await window
      .getByRole('tab', { name: /Terminal 2/ })
      .getByRole('button', { name: 'Close tab' })
      .click()
    await expect(window.getByRole('tab', { name: /Terminal 2/ })).toHaveCount(0)
    await expect(window.getByRole('tab', { name: /Terminal 1/ })).toBeVisible()
  })
})
