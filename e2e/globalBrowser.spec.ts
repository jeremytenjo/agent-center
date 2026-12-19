import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from './fixtures/launchApp/launchApp'

/** Global Browser page: reuses project browser components on the Default profile. */
test.describe('global browser', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    launched = (await launchApp({ openProject: false })).launched
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('opens a website in a visible native preview view', async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Browser' }).click()
    const address = window.getByRole('combobox', { name: 'Content tab address' })
    await expect(address).toBeVisible()

    await address.fill(launched.serverUrl)
    await address.press('Enter')

    await expect
      .poll(async () => {
        return await launched.app.evaluate(({ BrowserWindow }) => {
          const win = BrowserWindow.getAllWindows().find((candidate) =>
            candidate.webContents.getURL().includes('#/browser'),
          )
          const child = win?.contentView.children[0]
          if (!child) return { visible: false, width: 0, height: 0 }
          const bounds = child.getBounds()
          return {
            visible: child.getVisible(),
            width: bounds.width,
            height: bounds.height,
          }
        })
      })
      .toMatchObject({
        visible: true,
      })

    await expect
      .poll(async () => {
        return await launched.app.evaluate(({ BrowserWindow }) => {
          const win = BrowserWindow.getAllWindows().find((candidate) =>
            candidate.webContents.getURL().includes('#/browser'),
          )
          const bounds = win?.contentView.children[0]?.getBounds()
          return (bounds?.width ?? 0) > 100 && (bounds?.height ?? 0) > 100
        })
      })
      .toBe(true)
  })
})
