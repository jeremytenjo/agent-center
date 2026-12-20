import { basename } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'
import { waitForProjectPage } from '../fixtures/waitForProjectPage/waitForProjectPage'

type WheelGlobals = { wheelPress?: () => void }

/**
 * The Project Wheel overlay: the global shortcut opens it, and the overlay
 * page talks to the host only through its own preload (`projectWheel:*`).
 * The shortcut is captured instead of registered, and pressed from the test.
 */
test.describe('Project Wheel overlay', () => {
  test.skip(process.platform !== 'darwin', 'The Project Wheel is a macOS feature.')
  let launched: LaunchedApp

  const overlayVisible = () =>
    launched.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some(
        (window) =>
          window.webContents.getURL().endsWith('projectWheel.html') && window.isVisible(),
      ),
    )

  /** Presses the shortcut and returns the overlay page once the wheel shows. */
  const openWheel = async (): Promise<Page> => {
    await launched.app.evaluate(({ app }) => {
      // The wheel closes when it loses the focus, and another app may hold it
      // while tests run.
      app.focus({ steal: true })
      ;(globalThis as WheelGlobals).wheelPress?.()
    })
    let overlay: Page | undefined
    await expect
      .poll(() => {
        overlay = launched.app
          .windows()
          .find((page) => page.url().endsWith('projectWheel.html'))
        return Boolean(overlay)
      })
      .toBe(true)
    await expect(overlay!.getByRole('menu', { name: 'Switch project' })).toBeVisible()
    await expect.poll(overlayVisible).toBe(true)
    return overlay!
  }

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
    await launched.app.evaluate(({ globalShortcut }) => {
      // Never take a real global shortcut on the machine running the tests.
      globalShortcut.register = (_accelerator: string, callback: () => void) => {
        ;(globalThis as WheelGlobals).wheelPress = callback
        return true
      }
    })
    // Applying the settings registers the shortcut again, now captured.
    await launched.window.evaluate(() =>
      (
        window as unknown as {
          agentCenterDesktop: { saveProjectWheelSettings: (input: unknown) => unknown }
        }
      ).agentCenterDesktop.saveProjectWheelSettings({
        enabled: true,
        // The captured callback doesn't actually hold a keyboard modifier.
        shortcut: 'F13',
        openAtLogin: false,
      }),
    )
    await expect
      .poll(() =>
        launched.app.evaluate(() => typeof (globalThis as WheelGlobals).wheelPress),
      )
      .toBe('function')
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('Escape dismisses the wheel', async () => {
    const overlay = await openWheel()
    await overlay.keyboard.press('Escape')
    await expect.poll(overlayVisible).toBe(false)
  })

  test('picking a project switches to its window', async () => {
    const overlay = await openWheel()
    // Another window has the focus first, so the switch is visible.
    await launched.app.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows())
        if (!window.webContents.getURL().endsWith('projectWheel.html')) window.blur()
    })
    await expect(
      overlay.getByRole('menuitem', {
        name: basename(launched.project.root),
        exact: true,
      }),
    ).toBeVisible()
    // With one project its wedge lies under the hub's buttons; 1 picks it.
    await overlay.keyboard.press('Digit1')
    await expect.poll(overlayVisible).toBe(false)
    await expect
      .poll(() =>
        launched.app.evaluate(
          ({ BrowserWindow }) =>
            BrowserWindow.getFocusedWindow()?.webContents.getURL() ?? '',
        ),
      )
      .toMatch(new RegExp(`^${launched.serverUrl}/`))
  })

  test('floating buttons above the wheel open the four global pages', async () => {
    const destinations = [
      { label: 'Email', hash: '#/email' },
      { label: 'Personal Assistant', hash: '#/personal-assistant' },
      { label: 'Browser', hash: '#/browser' },
      { label: 'Settings', hash: '#/settings/ai-providers' },
    ]
    for (const destination of destinations) {
      const overlay = await openWheel()
      const shortcuts = overlay.getByRole('group', { name: 'Agent Center pages' })
      const wheel = await overlay
        .getByRole('menu', { name: 'Switch project' })
        .boundingBox()
      const row = await shortcuts.boundingBox()
      expect(row!.y + row!.height).toBeLessThanOrEqual(wheel!.y)
      for (const item of destinations)
        await expect(
          shortcuts.getByRole('button', { name: item.label, exact: true }),
        ).toBeVisible()
      await shortcuts
        .getByRole('button', { name: destination.label, exact: true })
        .click()
      await expect.poll(overlayVisible).toBe(false)
      await expect
        .poll(
          () =>
            launched.app.evaluate(({ BrowserWindow }) =>
              BrowserWindow.getAllWindows().map((window) => window.webContents.getURL()),
            ),
          { timeout: 45_000, message: `Open ${destination.label}` },
        )
        .toContainEqual(expect.stringMatching(new RegExp(`${destination.hash}$`)))
    }
  })

  test('Add project opens the create form on the Projects page', async () => {
    const overlay = await openWheel()
    await overlay.keyboard.press('KeyN')
    await expect.poll(overlayVisible).toBe(false)
    const { page: projects } = await waitForProjectPage({
      pages: () => launched.app.windows(),
      screen: 'projects',
    })
    await expect(projects.getByRole('dialog', { name: 'Create project' })).toBeVisible()
  })
})
