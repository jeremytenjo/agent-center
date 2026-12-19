import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

/**
 * The App Settings cards that talk to the desktop host: macOS permissions,
 * Keep Mac awake, Project Wheel and Phone access. Each one goes through its
 * IPC route; native prompts are stubbed in the main process.
 */
test.describe('desktop settings cards', () => {
  test.skip(process.platform !== 'darwin', 'These settings exist in the macOS app.')
  let launched: LaunchedApp

  const openTab = async (tab: string) => {
    await launched.window.evaluate((hash) => {
      window.location.hash = hash
    }, `#/settings/${tab}`)
    await expect(
      launched.window.getByRole('heading', { name: 'Agent Center settings' }),
    ).toBeVisible()
  }

  /** The settings card with this heading. */
  const card = (title: string) =>
    launched.window
      .locator('[data-slot=card]')
      .filter({ has: launched.window.getByRole('heading', { name: title, exact: true }) })

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('Permissions asks macOS for access and explains the restart', async () => {
    await launched.app.evaluate(({ systemPreferences, desktopCapturer, shell }) => {
      const state = { screen: 'denied', accessibility: false, opened: [] as string[] }
      Object.assign(globalThis, { permissionStub: state })
      systemPreferences.getMediaAccessStatus = () =>
        state.screen as ReturnType<typeof systemPreferences.getMediaAccessStatus>
      systemPreferences.isTrustedAccessibilityClient = (prompt: boolean) => {
        // Asking with a prompt is what macOS answers by granting here.
        if (prompt) state.accessibility = true
        return state.accessibility
      }
      desktopCapturer.getSources = async () => []
      shell.openExternal = async (url: string) => {
        state.opened.push(url)
      }
    })
    await openTab('permissions')
    const screen = card('Screen Recording')
    const accessibility = card('Accessibility')

    await screen.getByRole('button', { name: 'Grant access' }).click()
    // Screen Recording was already denied, so the settings pane opens.
    await expect(screen).toContainText('Turn on Agent Center in System Settings')
    expect(
      await launched.app.evaluate(
        () =>
          (globalThis as unknown as { permissionStub: { opened: string[] } })
            .permissionStub.opened,
      ),
    ).toEqual([
      'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    ])

    await accessibility.getByRole('button', { name: 'Grant access' }).click()
    await expect(accessibility.getByText('Granted', { exact: true })).toBeVisible()

    // A grant made in System Settings shows up without leaving the page.
    await launched.app.evaluate(() => {
      ;(
        globalThis as unknown as { permissionStub: { screen: string } }
      ).permissionStub.screen = 'granted'
    })
    await expect(screen.getByText('Granted', { exact: true })).toBeVisible()
  })

  test('Keep Mac awake turns on after pmset sees it, and Validate checks again', async () => {
    await openTab('permissions')
    const keepAwake = card('Keep Mac awake')
    const toggle = keepAwake.getByRole('switch', { name: 'Keep Mac awake' })
    await expect(toggle).not.toBeChecked()

    await toggle.click()
    await expect(toggle).toBeChecked()
    await expect(keepAwake.getByRole('status')).toContainText('Validated.')

    await keepAwake.getByRole('button', { name: 'Validate' }).click()
    await expect(keepAwake.getByRole('status')).toContainText('Validated.')

    await toggle.click()
    await expect(toggle).not.toBeChecked()
    // Off, Validate holds the assertion only while it checks, and stays off.
    await keepAwake.getByRole('button', { name: 'Validate' }).click()
    await expect(keepAwake.getByRole('status')).toContainText('Validated.')
    await expect(toggle).not.toBeChecked()
  })

  test('Project Wheel settings register and release the global shortcut', async () => {
    await launched.app.evaluate(({ globalShortcut }) => {
      const registered: string[] = []
      Object.assign(globalThis, { wheelShortcuts: registered })
      // Never take a real global shortcut on the machine running the tests.
      globalShortcut.register = (accelerator: string) => {
        registered.push(accelerator)
        return true
      }
    })
    const registered = () =>
      launched.app.evaluate(
        () => (globalThis as unknown as { wheelShortcuts: string[] }).wheelShortcuts,
      )
    await openTab('project-wheel')
    const wheel = card('Project Wheel')
    const toggle = wheel.getByRole('switch', { name: 'Project Wheel' })
    await expect(toggle).toBeChecked()
    await expect(wheel.getByLabel('Shift Space', { exact: true })).toBeVisible()

    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await expect(wheel.getByRole('button', { name: 'Change shortcut' })).toBeDisabled()

    await toggle.click()
    await expect(toggle).toBeChecked()
    await expect.poll(registered).toEqual(['Shift+Space'])

    await wheel.getByRole('button', { name: 'Change shortcut' }).click()
    await expect(
      wheel.getByRole('button', { name: 'Press the new shortcut…' }),
    ).toBeFocused()
    await launched.window.keyboard.press('Control+Alt+KeyP')
    await expect(wheel.getByRole('button', { name: 'Reset' })).toBeVisible()
    await expect.poll(registered).toEqual(['Shift+Space', 'Control+Alt+P'])

    await wheel.getByRole('button', { name: 'Reset' }).click()
    await expect(wheel.getByRole('button', { name: 'Reset' })).toHaveCount(0)
    await expect.poll(registered).toEqual(['Shift+Space', 'Control+Alt+P', 'Shift+Space'])

    // The change persists in the settings file, so it survives a reload.
    await launched.window.reload()
    await openTab('project-wheel')
    await expect(wheel.getByRole('switch', { name: 'Project Wheel' })).toBeChecked()
  })

  test('Phone access shows it is off with nothing to pair', async () => {
    // Turning it on runs the real `tailscale serve` and listens on a fixed
    // port, so the test only checks the status the host reports.
    await openTab('phone-access')
    const phone = card('Phone access')
    await expect(phone.getByRole('switch', { name: 'Phone access' })).not.toBeChecked()
    await expect(phone.getByRole('button', { name: 'Pair a phone' })).toHaveCount(0)
  })
})
