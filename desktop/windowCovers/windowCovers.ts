import { WebContentsView } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import type { AppWindow } from '../appWindows/appWindow'
import { launchScreenHtml } from '../launchScreenHtml/launchScreenHtml'
import { projectTransitionHtml } from '../projectTransition/projectTransition'

/**
 * Views that cover a whole window: the startup splash while a project page
 * loads, and the project transition while a window switches projects.
 */

const coverPreferences = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
} as const

export function launchScreenAddress(props: {
  home: string
  progressStartedAt?: number
}): string {
  const logoFile = existsSync(path.join(props.home, 'public', 'agent-center-logo.png'))
    ? path.join(props.home, 'public', 'agent-center-logo.png')
    : path.join(props.home, 'public', 'logo-dark.png')
  const resolve = createRequire(path.join(props.home, 'package.json')).resolve
  const motionDirectory = path.dirname(resolve('motion/package.json'))
  return `data:text/html;charset=utf-8,${encodeURIComponent(
    launchScreenHtml({
      logoDataUrl: `data:image/png;base64,${readFileSync(logoFile).toString('base64')}`,
      motionSource: readFileSync(path.join(motionDirectory, 'dist', 'motion.js'), 'utf8'),
      progressStartedAt: props.progressStartedAt,
    }).html,
  )}`
}

function fillWindow(target: AppWindow, view: WebContentsView): void {
  const bounds = target.window.getContentBounds()
  view.setBounds({ x: 0, y: 0, width: bounds.width, height: bounds.height })
}

/** Keeps the covers sized to the window. */
export function resizeWindowCovers(target: AppWindow): void {
  if (target.projectTransition) fillWindow(target, target.projectTransition)
  if (target.launchCover) fillWindow(target, target.launchCover)
}

export function clearLaunchCover(target: AppWindow): void {
  const cover = target.launchCover
  if (!cover) return
  target.launchCover = undefined
  if (!target.window.isDestroyed()) target.window.contentView.removeChildView(cover)
  cover.webContents.close()
}

/** Keep the splash above the window until the loaded page has something to show. */
export async function coverUntilPainted(target: AppWindow, props: { home: string }) {
  if (target.projectTransition || target.window.isDestroyed()) return
  const view = new WebContentsView({ webPreferences: coverPreferences })
  try {
    await view.webContents.loadURL(
      launchScreenAddress({
        home: props.home,
        progressStartedAt: target.launchProgressStartedAt,
      }),
    )
    if (target.window.isDestroyed()) {
      view.webContents.close()
      return
    }
    fillWindow(target, view)
    view.setBackgroundColor('#1a1a1d')
    target.window.contentView.addChildView(view)
    target.launchCover = view
  } catch (error) {
    view.webContents.close()
    throw error
  }
}

export async function playLaunchExit(target: AppWindow): Promise<void> {
  const cover = target.launchCover
  if (!cover || cover.webContents.isDestroyed()) return
  cover.setBackgroundColor('#00000000')
  await cover.webContents.executeJavaScript('window.launchExit()').catch(() => undefined)
}

export async function waitForAppPaint(target: AppWindow): Promise<void> {
  const painted = target.window.webContents
    .executeJavaScript(
      `new Promise((resolve) => {
        const tick = () => {
          const root = document.getElementById('root')
          if (root && root.childElementCount > 0) requestAnimationFrame(() => resolve(true))
          else requestAnimationFrame(tick)
        }
        tick()
      })`,
    )
    .catch(() => undefined)
  await Promise.race([painted, new Promise((resolve) => setTimeout(resolve, 15000))])
}

export function clearProjectTransition(target: AppWindow): void {
  if (target.projectTransitionTimer) clearTimeout(target.projectTransitionTimer)
  target.projectTransitionTimer = undefined
  const transition = target.projectTransition
  if (!transition) return
  target.projectTransition = undefined
  if (!target.window.isDestroyed()) target.window.contentView.removeChildView(transition)
  transition.webContents.close()
}

export async function showProjectTransition(
  target: AppWindow,
  props: { projectName: string },
): Promise<void> {
  clearProjectTransition(target)
  const view = new WebContentsView({ webPreferences: coverPreferences })
  const html = projectTransitionHtml({
    projectName: props.projectName,
    platform: process.platform,
  })
  try {
    await view.webContents.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
    )
    fillWindow(target, view)
    target.window.contentView.addChildView(view)
    target.projectTransition = view
    target.projectTransitionTimer = setTimeout(
      () => clearProjectTransition(target),
      15000,
    )
  } catch (error) {
    view.webContents.close()
    throw error
  }
}
