import { mkdirSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, type Page } from '@playwright/test'

import type { LaunchedApp } from '../../../../e2e/fixtures/launchApp/launchApp'
import { showCursor } from '../showCursor/showCursor'

type WheelGlobals = { wheelPress?: () => void }

/**
 * Gets the real Project Wheel overlay ready for a post video, the way the e2e
 * spec drives it: the global shortcut is captured instead of registered (so the
 * machine's own shortcut is never taken), the wheel opens at the center of the
 * screen instead of at the person's pointer, and the wheel lists fictional
 * projects. Each project is an empty folder in a temporary directory, so the
 * registry stays real while nothing on screen points at a real repository.
 */
export async function projectWheelDemo(props: {
  launched: LaunchedApp
  /** Fictional project names, added after the demo project in this order. */
  projects: string[]
}): Promise<{
  /** Presses the captured shortcut and returns the overlay page once the wheel shows. */
  openWheel: () => Promise<Page>
  /** Whether the overlay window is on screen. */
  wheelVisible: () => Promise<boolean>
  /** The wheel's center in the overlay page, where its pointer starts. */
  center: { x: number; y: number }
}> {
  const { app } = props.launched
  const userData = await app.evaluate(({ app }) => app.getPath('userData'))
  const file = join(userData, 'projects.json')
  const registry = JSON.parse(await readFile(file, 'utf8')) as {
    projects: { name: string; path: string }[]
  }
  const base = join(tmpdir(), `post-video-projects-${Date.now()}`)
  const added = props.projects.map((name) => {
    const path = join(base, name)
    mkdirSync(join(path, '.git'), { recursive: true })
    return { name, path }
  })
  writeFileSync(file, JSON.stringify({ projects: [...registry.projects, ...added] }))

  const display = await app.evaluate(({ globalShortcut, screen }) => {
    // Never take a real global shortcut on the machine making the video.
    globalShortcut.register = (_accelerator: string, callback: () => void) => {
      ;(globalThis as WheelGlobals).wheelPress = callback
      return true
    }
    // The wheel opens at the pointer; open it at the screen's center instead.
    const primary = screen.getPrimaryDisplay()
    const area = primary.workArea
    const cursor = {
      x: Math.round(area.x + area.width / 2),
      y: Math.round(area.y + area.height / 2),
    }
    screen.getCursorScreenPoint = () => cursor
    return { cursor, bounds: primary.bounds }
  })
  await props.launched.window.evaluate(() =>
    (
      window as unknown as {
        agentCenterDesktop: { saveProjectWheelSettings: (input: unknown) => unknown }
      }
    ).agentCenterDesktop.saveProjectWheelSettings({
      enabled: true,
      // A key the wheel needs no held modifier for; the capture never registers it.
      shortcut: 'F13',
      openAtLogin: false,
    }),
  )
  await expect
    .poll(() => app.evaluate(() => typeof (globalThis as WheelGlobals).wheelPress))
    .toBe('function')
  // App Settings shows the default shortcut people use, not the stand-in key.
  await app.evaluate(({ ipcMain }) => {
    const handlers = (
      ipcMain as unknown as {
        _invokeHandlers: Map<string, (...args: unknown[]) => unknown>
      }
    )._invokeHandlers
    const real = handlers.get('projectWheel:settings')!
    ipcMain.removeHandler('projectWheel:settings')
    ipcMain.handle('projectWheel:settings', async (...args) => {
      const status = (await real(...args)) as { settings: Record<string, unknown> }
      return { ...status, settings: { ...status.settings, shortcut: 'Shift+Space' } }
    })
  })

  const wheelVisible = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some(
        (window) =>
          window.webContents.getURL().endsWith('projectWheel.html') && window.isVisible(),
      ),
    )
  let cursorShown = false
  const openWheel = async (): Promise<Page> => {
    await app.evaluate(({ app }) => {
      app.focus({ steal: true })
      ;(globalThis as WheelGlobals).wheelPress?.()
    })
    let overlay: Page | undefined
    await expect
      .poll(() => {
        overlay = app.windows().find((page) => page.url().endsWith('projectWheel.html'))
        return Boolean(overlay)
      })
      .toBe(true)
    await overlay!.getByRole('menu', { name: 'Switch project' }).first().waitFor()
    await expect.poll(wheelVisible).toBe(true)
    if (!cursorShown) {
      await showCursor({ page: overlay! })
      cursorShown = true
    }
    return overlay!
  }
  return {
    openWheel,
    wheelVisible,
    center: {
      x: display.cursor.x - display.bounds.x,
      y: display.cursor.y - display.bounds.y,
    },
  }
}
