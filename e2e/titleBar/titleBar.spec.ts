import { expect, test } from '@playwright/test'

import { launchApp } from '../fixtures/launchApp/launchApp'

test('the title bar menu opens Agent Center Settings from a project', async () => {
  test.skip(process.platform !== 'darwin', 'The desktop title bar is shown on macOS.')
  const { launched } = await launchApp()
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

test('pinned Composer View keeps the title bar usable down to 300 pixels', async () => {
  test.skip(process.platform !== 'darwin', 'The desktop title bar is shown on macOS.')
  const { launched } = await launchApp()
  try {
    const page = launched.window
    const bar = page
      .getByRole('banner')
      .filter({ has: page.getByRole('button', { name: 'More actions', exact: true }) })
    await expect(bar).toBeVisible()
    const window = await launched.app.browserWindow(page)
    await window.evaluate((win) => {
      win.webContents.send('window:title-menu-action', 'toggle-pin')
      win.webContents.send('window:title-menu-action', 'toggle-composer-view')
    })
    await expect(bar.getByRole('button', { name: 'Exit Composer View' })).toBeVisible()
    await expect(bar.getByRole('button', { name: 'Unpin from Top' })).toBeVisible()
    for (const width of [1024, 768, 640, 555, 430, 384, 320, 300]) {
      await window.evaluate((win, width) => win.setSize(width, 740), width)
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
      await expect
        .poll(() =>
          bar.evaluate((header) => {
            const bounds = header.getBoundingClientRect()
            return [...header.querySelectorAll('button,a,li')]
              .filter((item) => {
                const rect = item.getBoundingClientRect()
                return (
                  rect.width &&
                  (rect.right > bounds.right ||
                    rect.top < bounds.top ||
                    rect.bottom > bounds.bottom ||
                    rect.left < 80)
                )
              })
              .map((item) => item.outerHTML.slice(0, 120))
          }),
        )
        .toEqual([])
    }
    await bar.getByRole('button', { name: 'Projects and workspaces' }).click()
    await expect(page.getByRole('menuitem', { name: 'Main', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await bar.getByRole('button', { name: /Open notifications/ }).click()
    await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeInViewport({
      ratio: 1,
    })
    await page.keyboard.press('Escape')
    await bar.getByRole('button', { name: 'Exit Composer View' }).click()
    await expect(bar.getByRole('button', { name: 'Exit Composer View' })).toHaveCount(0)
  } finally {
    await launched.close()
  }
})
