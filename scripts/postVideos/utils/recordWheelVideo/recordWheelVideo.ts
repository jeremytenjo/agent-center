import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import type { Page } from '@playwright/test'

import type { LaunchedApp } from '../../../../e2e/fixtures/launchApp/launchApp'
import { composeMacVideo } from '../composeMacVideo/composeMacVideo'
import { demoActions } from '../demoActions/demoActions'
import { ENCODE_ARGS, OUTPUT } from '../prepareComposition/prepareComposition'
import { prepareMacWindow } from '../prepareMacWindow/prepareMacWindow'
import type { projectWheelDemo } from '../projectWheelDemo/projectWheelDemo'
import {
  recordScreencast,
  type ScreencastFrame,
} from '../recordScreencast/recordScreencast'
import { showCursor } from '../showCursor/showCursor'

const repositoryRoot = resolve(import.meta.dirname, '..', '..', '..', '..')

/**
 * The scale the app window gets in `composeMacVideo` (1280 points shown 1536
 * pixels wide). The overlay uses the same scale, so the wheel and the window
 * keep their real sizes against each other.
 */
const SCALE = (OUTPUT.width * 0.8) / 1280

type Wheel = Awaited<ReturnType<typeof projectWheelDemo>>

/**
 * Records a Project Wheel post video from the real app: the app window and the
 * wheel's transparent overlay window are captured at the same time, then the
 * overlay is laid over the framed window on a macOS wallpaper, the way the
 * wheel floats over the desktop. The overlay frames keep their alpha (PNG), and
 * the frame shows only the overlay around the screen's center.
 */
export async function recordWheelVideo(props: {
  launched: LaunchedApp
  wheel: Wheel
  /** The app window to record, when it is not the project window (it must be the only visible one). */
  page?: Page
  post: string
  fileName: string
  /**
   * Where the frame centers, in points from the wheel's center, for wheels
   * that open away from it (cascading wheels go up and to the left).
   */
  focus?: { x: number; y: number }
  /** Puts the app window in its first frame before recording starts. */
  setup?: (props: { page: Page }) => Promise<void>
  scenario: (props: {
    page: Page
    demo: ReturnType<typeof demoActions>
    /** Opens the wheel and returns paced actions on its overlay page. */
    openWheel: () => Promise<{ overlay: Page; demo: ReturnType<typeof demoActions> }>
    /** Waits for the wheel to close, so the video stops showing it. */
    wheelClosed: () => Promise<void>
  }) => Promise<void>
}): Promise<{ video: string }> {
  const workDirectory = await mkdtemp(join(tmpdir(), `post-video-${props.post}-`))
  const output = join(repositoryRoot, 'content', 'posts', props.post, props.fileName)
  const page = props.page ?? props.launched.window
  try {
    const { windowShot } = await prepareMacWindow({
      app: props.launched.app,
      page,
      workDirectory,
    })
    await showCursor({ page })
    await props.setup?.({ page })
    // Open the wheel once so its page exists, and its pointer starts at the center.
    const overlay = await props.wheel.openWheel()
    await overlay.mouse.move(props.wheel.center.x, props.wheel.center.y)
    await overlay.keyboard.press('Escape')
    await waitUntil(async () => !(await props.wheel.wheelVisible()))
    const display = await overlay.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
    }))
    await page.waitForTimeout(600)

    const { screencast: main } = await recordScreencast({
      page,
      directory: join(workDirectory, 'frames'),
    })
    const { screencast: wheel } = await recordScreencast({
      page: overlay,
      directory: join(workDirectory, 'overlay'),
      format: 'png',
      maxWidth: 3840,
    })
    // When the wheel is hidden its page stops painting, and it may still deliver
    // frames painted before it hid, so only frames between opening the wheel and
    // seeing it close count; the overlay shows nothing at other times.
    const hidden: number[] = [Date.now() / 1000]
    const shown: number[] = []
    const overlayDemo = demoActions({ page: overlay })
    const scenario = props.scenario({
      page,
      demo: demoActions({ page }),
      openWheel: async () => {
        shown.push(Date.now() / 1000)
        await props.wheel.openWheel()
        // The overlay also hears the real pointer; start the demo's at the hub.
        const { x, y } = props.wheel.center
        await overlay.mouse.move(x + 1, y + 1)
        await overlay.mouse.move(x, y)
        return { overlay, demo: overlayDemo }
      },
      wheelClosed: async () => {
        await waitUntil(async () => !(await props.wheel.wheelVisible()))
        hidden.push(Date.now() / 1000)
      },
    })
    await scenario.catch(async (error) => {
      await overlay
        .screenshot({
          path: join(
            repositoryRoot,
            'test-results',
            'post-videos',
            `${props.post}-failure.png`,
          ),
        })
        .catch(() => undefined)
      throw error
    })
    const [{ frames, endedAt }, overlayCapture] = await Promise.all([
      main.stop(),
      wheel.stop(),
    ])

    const base = join(workDirectory, 'base.mp4')
    await composeMacVideo({
      frames,
      endedAt,
      windowShot,
      workDirectory: join(workDirectory, 'base'),
      output: base,
    })
    const start = frames[0].timestamp
    const first = overlayCapture.frames[0]?.file
    if (!first) throw new Error('The wheel overlay captured no frames.')
    const [width, height] = execFileSync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0',
      first,
    ])
      .toString()
      .trim()
      .split(',')
      .map(Number)
    const blank = join(workDirectory, 'blank.png')
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `color=black@0:s=${width}x${height},format=rgba`,
      '-frames:v',
      '1',
      blank,
    ])
    const entries: ScreencastFrame[] = [
      ...overlayCapture.frames.filter((frame) =>
        shown.some(
          (openedAt) =>
            frame.timestamp >= openedAt &&
            !hidden.some((at) => at > openedAt && at <= frame.timestamp),
        ),
      ),
      ...hidden.map((timestamp) => ({ file: blank, timestamp })),
    ]
      .map((entry) => ({ ...entry, timestamp: Math.max(entry.timestamp, start) }))
      .sort((a, b) => a.timestamp - b.timestamp)
    const lines = entries.flatMap((entry, index) => {
      const next = entries[index + 1]?.timestamp ?? endedAt
      return [
        `file '${entry.file}'`,
        `duration ${Math.max(next - entry.timestamp, 0.001).toFixed(4)}`,
      ]
    })
    const list = join(workDirectory, 'overlay.txt')
    await writeFile(list, `${[...lines, `file '${entries.at(-1)!.file}'`].join('\n')}\n`)

    // The part of the screen around the wheel, at the window's scale.
    const pixels = width / display.width
    const crop = {
      width: Math.round((OUTPUT.width / SCALE) * pixels),
      height: Math.round((OUTPUT.height / SCALE) * pixels),
    }
    const x = Math.round(
      (props.wheel.center.x + (props.focus?.x ?? 0)) * pixels - crop.width / 2,
    )
    const y = Math.round(
      (props.wheel.center.y + (props.focus?.y ?? 0)) * pixels - crop.height / 2,
    )
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        base,
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        list,
        '-filter_complex',
        [
          `[1:v]fps=${OUTPUT.fps},format=rgba,crop=${crop.width}:${crop.height}:${x}:${y},scale=${OUTPUT.width}:${OUTPUT.height}:flags=lanczos[wheel]`,
          `[0:v][wheel]overlay=0:0:shortest=1,format=yuv420p[out]`,
        ].join(';'),
        '-map',
        '[out]',
        ...ENCODE_ARGS,
        output,
      ],
      { stdio: 'inherit' },
    )
    return { video: output }
  } finally {
    if (process.env.POST_VIDEO_KEEP) console.log(`Raw frames kept in ${workDirectory}`)
    else await rm(workDirectory, { recursive: true, force: true })
  }
}

async function waitUntil(check: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 15_000
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for the wheel.')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}
