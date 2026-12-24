import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { Page } from '@playwright/test'

export type ScreencastFrame = { file: string; timestamp: number }

export type Screencast = {
  /** Stops the capture and returns every frame, oldest first, and when it stopped. */
  stop: () => Promise<{ frames: ScreencastFrame[]; endedAt: number }>
}

/**
 * Captures what the page paints through the Chrome DevTools screencast: real
 * frames of the real app, at the window's device pixels. Frames arrive only when
 * the page paints, so each keeps when it arrived for the composition.
 */
export async function recordScreencast(props: {
  page: Page
  directory: string
  /** png keeps a transparent page's alpha, for the Project Wheel overlay. */
  format?: 'jpeg' | 'png'
  /** The widest frame to capture, in device pixels. */
  maxWidth?: number
  /** JPEG quality (1-100). Lower values encode faster for fluid animations. */
  quality?: number
}): Promise<{ screencast: Screencast }> {
  const format = props.format ?? 'jpeg'
  await mkdir(props.directory, { recursive: true })
  const session = await props.page.context().newCDPSession(props.page)
  const frames: ScreencastFrame[] = []
  const writes: Promise<void>[] = []
  let clockOffset: number | undefined
  session.on('Page.screencastFrame', (frame) => {
    // Ack immediately before base64 decoding / disk I/O so Chromium pipelines
    // the next frame without waiting on Node.
    void session
      .send('Page.screencastFrameAck', { sessionId: frame.sessionId })
      .catch(() => undefined)
    const now = Date.now() / 1000
    const metaTs = frame.metadata?.timestamp
    let timestamp = now
    if (typeof metaTs === 'number' && Number.isFinite(metaTs)) {
      if (clockOffset === undefined) clockOffset = now - metaTs
      timestamp = metaTs + clockOffset
    }
    const file = join(
      props.directory,
      `${String(frames.length).padStart(6, '0')}.${format === 'png' ? 'png' : 'jpg'}`,
    )
    frames.push({ file, timestamp })
    writes.push(writeFile(file, Buffer.from(frame.data, 'base64')))
  })
  await session.send('Page.startScreencast', {
    format,
    ...(format === 'jpeg' ? { quality: props.quality ?? 90 } : {}),
    maxWidth: props.maxWidth ?? 4096,
    maxHeight: props.maxWidth ?? 4096,
    everyNthFrame: 1,
  })
  return {
    screencast: {
      stop: async () => {
        const endedAt = Date.now() / 1000
        await session.send('Page.stopScreencast').catch(() => undefined)
        await Promise.all(writes)
        await session.detach().catch(() => undefined)
        return { frames: [...frames], endedAt }
      },
    },
  }
}
