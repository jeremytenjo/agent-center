import { expect, test } from '@playwright/test'

import { launchApp } from '../fixtures/launchApp/launchApp'

test('the title bar menu opens Agent Center Settings from a project', async () => {
  test.skip(process.platform !== 'darwin', 'The desktop title bar is shown on macOS.')
  const { launched } = await launchApp({ env: { AGENT_CENTER_SOURCE: '1' } })
  try {
    await launched.app.evaluate(({ Menu }) => {
      // Playwright cannot click a native menu item. Select it from the menu
      // Electron actually builds when the title bar button is clicked.
      Menu.prototype.popup = function (options) {
        const settings = this.items.find((item) => item.label === 'Agent Center Settings')
        settings?.click(settings, options?.window, {})
      }
    })

    await launched.window
      .getByRole('button', { name: 'More actions', exact: true })
      .click()
    await expect(
      launched.window.getByRole('heading', { name: 'Agent Center settings' }),
    ).toBeVisible()
    await expect(
      launched.window.getByRole('tab', { name: 'AI Providers' }),
    ).toHaveAttribute('aria-selected', 'true')
  } finally {
    await launched.close()
  }
})
