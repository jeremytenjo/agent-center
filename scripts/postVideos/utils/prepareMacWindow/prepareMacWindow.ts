import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

import type { ElectronApplication, Page } from '@playwright/test'

export type WindowShot = { file: string; width: number; height: number; scale: number }

/**
 * Sizes and focuses the app window that will be recorded, then takes a real
 * macOS screenshot of it (`screencapture -l`, no shadow) for its corners and
 * active traffic lights. Needs Screen Recording permission for the terminal.
 */
export async function prepareMacWindow(props: {
  app: ElectronApplication
  page: Page
  workDirectory: string
  size?: { width: number; height: number }
}): Promise<{ windowShot: WindowShot; mediaSourceId: string }> {
  const size = props.size ?? { width: 1280, height: 800 }
  const window = await props.app.evaluate(({ BrowserWindow, app, screen }, size) => {
    const target = BrowserWindow.getAllWindows().find((window) => window.isVisible())
    if (!target) throw new Error('No visible window to record.')
    target.setSize(size.width, size.height)
    target.center()
    app.focus({ steal: true })
    target.focus()
    return {
      mediaSourceId: target.getMediaSourceId(),
      scale: screen.getDisplayMatching(target.getBounds()).scaleFactor,
    }
  }, size)
  await props.page.waitForTimeout(800)
  const windowId = window.mediaSourceId.split(':')[1]
  const file = join(props.workDirectory, 'window.png')
  execFileSync('mkdir', ['-p', props.workDirectory])
  if (process.env.POST_VIDEO_WINDOW_FRAME)
    execFileSync('cp', [process.env.POST_VIDEO_WINDOW_FRAME, file])
  else execFileSync('screencapture', ['-x', '-o', `-l${windowId}`, file])
  return {
    windowShot: {
      file,
      width: size.width * window.scale,
      height: size.height * window.scale,
      scale: window.scale,
    },
    mediaSourceId: window.mediaSourceId,
  }
}
