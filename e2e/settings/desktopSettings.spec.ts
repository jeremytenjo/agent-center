import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

/**
 * The App Settings cards that talk to the desktop host: macOS permissions,
 * Keep Mac awake and Project Wheel (phone access has its own spec). Each one goes through its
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

  test('Computer use lists the macOS access it needs, asks for it and explains the restart', async () => {
    await launched.app.evaluate(({ systemPreferences, desktopCapturer, shell }) => {
      const state = {
        screen: 'denied',
        accessibility: false,
        opened: [] as string[],
        revealed: [] as string[],
      }
      Object.assign(globalThis, { permissionStub: state })
      systemPreferences.getMediaAccessStatus = () =>
        state.screen as ReturnType<typeof systemPreferences.getMediaAccessStatus>
      // Newer macOS versions never prompt for Accessibility; asking changes nothing.
      systemPreferences.isTrustedAccessibilityClient = () => state.accessibility
      desktopCapturer.getSources = async () => []
      shell.openExternal = async (url: string) => {
        state.opened.push(url)
      }
      shell.showItemInFolder = (path: string) => {
        state.revealed.push(path)
      }
    })
    await openTab('permissions')
    const computerUse = card('Computer use')
    const screen = computerUse.getByRole('listitem', { name: 'Screen Recording' })
    const accessibility = computerUse.getByRole('listitem', { name: 'Accessibility' })
    // The access lives in the Computer use card, not in cards of its own.
    await expect(card('Screen Recording')).toHaveCount(0)

    await screen.getByRole('button', { name: 'Grant access' }).click()
    // Screen Recording was already denied, so the settings pane opens.
    await expect(screen).toContainText('Drag Agent Center from the Finder window')
    // macOS's "Quit & Reopen" starts bare Electron, so the card offers its own restart.
    await expect(
      computerUse.getByRole('button', { name: 'Restart Agent Center' }),
    ).toBeVisible()
    expect(
      await launched.app.evaluate(
        () =>
          (globalThis as unknown as { permissionStub: { opened: string[] } })
            .permissionStub.opened,
      ),
    ).toEqual([
      'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    ])

    // Accessibility opens its pane and shows the app in Finder to drag into the list.
    await accessibility.getByRole('button', { name: 'Grant access' }).click()
    await expect(accessibility).toContainText('Drag Agent Center from the Finder window')
    const stub = await launched.app.evaluate(
      () =>
        (
          globalThis as unknown as {
            permissionStub: { opened: string[]; revealed: string[] }
          }
        ).permissionStub,
    )
    expect(stub.opened.at(-1)).toBe(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    )
    // Both requests show the app in Finder to drag into the list.
    expect(stub.revealed).toHaveLength(2)
    expect(stub.revealed[1]).toMatch(/\.app$/)

    // Grants made in System Settings show up without leaving the page.
    await launched.app.evaluate(() => {
      const state = (
        globalThis as unknown as {
          permissionStub: { screen: string; accessibility: boolean }
        }
      ).permissionStub
      state.screen = 'granted'
      state.accessibility = true
    })
    await expect(screen.getByText('Granted', { exact: true })).toBeVisible()
    await expect(accessibility.getByText('Granted', { exact: true })).toBeVisible()
    await expect(
      computerUse.getByRole('button', { name: 'Restart Agent Center' }),
    ).toHaveCount(0)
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
})
