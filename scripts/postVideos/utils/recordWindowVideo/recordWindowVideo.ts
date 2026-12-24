import { writeFile } from 'node:fs/promises'

import type { Page } from '@playwright/test'

export type WindowVideoRecording = {
  stop: () => Promise<{ file: string; duration: number }>
}

/**
 * Records ONLY the target Electron BrowserWindow at 60fps via Chromium's
 * desktop capture API (`chromeMediaSourceId`) and `MediaRecorder`. Because it
 * binds to the window's media source ID, macOS captures only that window's
 * framebuffer even if other desktop windows overlap it.
 */
export async function recordWindowVideo(props: {
  page: Page
  mediaSourceId: string
  width: number
  height: number
  file: string
  fps?: number
}): Promise<{ recording: WindowVideoRecording }> {
  const fps = props.fps ?? 60
  const startedAt = await props.page.evaluate(
    async ({ mediaSourceId, width, height, fps }) => {
      const constraints = {
        audio: false,
        video: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: mediaSourceId,
            minWidth: width,
            maxWidth: width,
            minHeight: height,
            maxHeight: height,
            minFrameRate: fps,
            maxFrameRate: fps,
          },
        },
      } as unknown as MediaStreamConstraints
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      const mimeType = [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ].find((candidate) => MediaRecorder.isTypeSupported(candidate))
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 20_000_000,
      })
      const chunks: Blob[] = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data)
      }
      const stopped = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          for (const track of stream.getTracks()) track.stop()
          resolve(new Blob(chunks, { type: mimeType ?? 'video/webm' }))
        }
      })
      ;(window as unknown as Record<string, unknown>).__acWindowRecorder = {
        recorder,
        stopped,
      }
      recorder.start(250)
      return performance.now()
    },
    {
      mediaSourceId: props.mediaSourceId,
      width: props.width,
      height: props.height,
      fps,
    },
  )

  return {
    recording: {
      stop: async () => {
        const { base64, durationMs } = await props.page.evaluate(async (started) => {
          const state = (window as unknown as Record<string, unknown>)
            .__acWindowRecorder as
            | { recorder: MediaRecorder; stopped: Promise<Blob> }
            | undefined
          if (!state) throw new Error('Window video recorder was not started.')
          delete (window as unknown as Record<string, unknown>).__acWindowRecorder
          if (state.recorder.state !== 'inactive') state.recorder.stop()
          const blob = await state.stopped
          const durationMs = performance.now() - started
          const bytes = new Uint8Array(await blob.arrayBuffer())
          let binary = ''
          const step = 0x8000
          for (let offset = 0; offset < bytes.length; offset += step) {
            binary += String.fromCharCode(...bytes.subarray(offset, offset + step))
          }
          return { base64: btoa(binary), durationMs }
        }, startedAt)
        await writeFile(props.file, Buffer.from(base64, 'base64'))
        return { file: props.file, duration: Math.max(durationMs / 1000, 0.1) }
      },
    },
  }
}
