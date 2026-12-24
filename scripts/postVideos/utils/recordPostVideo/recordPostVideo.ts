import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium, type Page } from '@playwright/test'

import type { LaunchedApp } from '../../../../e2e/fixtures/launchApp/launchApp'
import { composeMacVideo } from '../composeMacVideo/composeMacVideo'
import { composePhoneVideo } from '../composePhoneVideo/composePhoneVideo'
import { demoActions } from '../demoActions/demoActions'
import { mirrorNativeViews } from '../mirrorNativeViews/mirrorNativeViews'
import { prepareMacWindow } from '../prepareMacWindow/prepareMacWindow'
import { recordScreencast } from '../recordScreencast/recordScreencast'
import { recordWindowVideo } from '../recordWindowVideo/recordWindowVideo'
import { showCursor } from '../showCursor/showCursor'
import { showTouches } from '../showTouches/showTouches'

const repositoryRoot = resolve(import.meta.dirname, '..', '..', '..', '..')

/** The phone screen post videos use, in CSS pixels, at 3x. */
const PHONE = { width: 390, height: 844, scale: 3 }

/**
 * Records one Content Studio post video from the real app: the desktop window,
 * or with `phone` the app's phone layout in a phone-sized browser on the same
 * Agent Center server. It captures the scenario and writes the MP4 over a macOS
 * wallpaper into the post's folder. Work files stay in a temporary folder.
 */
export async function recordPostVideo(props: {
  launched: LaunchedApp
  /** The post folder under content/posts, for example 2026-12-19-my-post. */
  post: string
  /** The MP4's file name in the post folder. */
  fileName: string
  /** Record the phone layout instead of the desktop window. */
  phone?: boolean
  /** Capture the Browser panel's pages, which are native views the screencast misses. */
  nativeViews?: boolean
  /** Output frame rate for desktop videos (defaults to 60 for window capture, 30 for screencast). */
  fps?: number
  /**
   * Capture the Electron window directly at 60fps via Chromium desktop capture
   * (`chromeMediaSourceId` + `MediaRecorder`). Enabled by default for desktop
   * videos; pass `false` to fall back to the CDP screencast.
   */
  smoothCapture?: boolean
  /** Cap screencast capture width when falling back to CDP screencast. */
  maxWidth?: number
  /** Called with the page before setup, for example to stage fictional email. */
  prepare?: (props: { page: Page }) => Promise<void>
  /** Puts the app in its first frame before recording starts. */
  setup?: (props: { page: Page }) => Promise<void>
  scenario: (props: { page: Page; demo: ReturnType<typeof demoActions> }) => Promise<void>
}): Promise<{ video: string }> {
  const workDirectory = await mkdtemp(join(tmpdir(), `post-video-${props.post}-`))
  const output = join(repositoryRoot, 'content', 'posts', props.post, props.fileName)
  const browser = props.phone ? await chromium.launch() : undefined
  try {
    const page = browser
      ? await (
          await browser.newContext({
            viewport: { width: PHONE.width, height: PHONE.height },
            deviceScaleFactor: PHONE.scale,
            isMobile: true,
            hasTouch: true,
            colorScheme: 'dark',
          })
        ).newPage()
      : props.launched.window
    await props.prepare?.({ page })
    const macWindow = props.phone
      ? undefined
      : await prepareMacWindow({
          app: props.launched.app,
          page,
          workDirectory,
        })
    const windowShot = macWindow?.windowShot
    if (props.phone) {
      await page.goto(`${props.launched.serverUrl}/`)
      await showTouches({ page })
    } else await showCursor({ page })
    await props.setup?.({ page })
    await page.waitForTimeout(600)
    // POST_VIDEO_PEEK=<folder> saves a screenshot of the first frame and skips the recording.
    const peek = process.env.POST_VIDEO_PEEK
    if (peek) {
      await page.screenshot({ path: join(peek, `${props.post}.png`) })
      return { video: '' }
    }
    const useSmoothCapture = Boolean(macWindow && props.smoothCapture !== false)
    const mirror =
      props.nativeViews && !props.phone && !useSmoothCapture
        ? await mirrorNativeViews({ app: props.launched.app, page })
        : undefined
    const windowCapture = useSmoothCapture
      ? await recordWindowVideo({
          page,
          mediaSourceId: macWindow!.mediaSourceId,
          width: macWindow!.windowShot.width,
          height: macWindow!.windowShot.height,
          file: join(workDirectory, 'window.webm'),
          fps: props.fps ?? 60,
        })
      : undefined
    const screencastCapture = useSmoothCapture
      ? undefined
      : await recordScreencast({
          page,
          directory: join(workDirectory, 'frames'),
          ...(props.maxWidth ? { maxWidth: props.maxWidth } : {}),
        })
    await props.scenario({ page, demo: demoActions({ page }) }).catch(async (error) => {
      // What the screen showed when the scenario failed, for fixing it.
      await page
        .screenshot({
          path: join(
            repositoryRoot,
            'test-results',
            'post-videos',
            `${props.post}-failure.png`,
          ),
        })
        .catch(() => undefined)
      await windowCapture?.recording.stop().catch(() => undefined)
      await mirror?.stop()
      throw error
    })
    if (windowCapture && windowShot) {
      const { file, duration } = await windowCapture.recording.stop()
      const { video } = await composeMacVideo({
        videoInput: { file, duration },
        windowShot,
        workDirectory,
        output,
        fps: props.fps ?? 60,
      })
      return { video }
    }
    const { frames, endedAt } = await screencastCapture!.screencast.stop()
    await mirror?.stop()
    const { video } = windowShot
      ? await composeMacVideo({
          frames,
          endedAt,
          windowShot,
          workDirectory,
          output,
          ...(props.fps ? { fps: props.fps } : {}),
        })
      : await composePhoneVideo({
          frames,
          endedAt,
          screen: {
            width: PHONE.width * PHONE.scale,
            height: PHONE.height * PHONE.scale,
          },
          workDirectory,
          output,
        })
    return { video }
  } finally {
    await browser?.close()
    // POST_VIDEO_KEEP=1 keeps the raw frames, for checking a recording.
    if (process.env.POST_VIDEO_KEEP) console.log(`Raw frames kept in ${workDirectory}`)
    else await rm(workDirectory, { recursive: true, force: true })
  }
}
