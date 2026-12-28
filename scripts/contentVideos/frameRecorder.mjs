// Content Studio's frame recorder for post video clips of web apps (moved from
// Social Seed's former announcement skill). Captures 4K Retina device-pixel
// screenshots only inside `recorder.capture(page, actions)` and encodes them into
// an MP4. Content Agents import it from their recording script by absolute path;
// the script brings its own Playwright `page` from the project being recorded.
// See docs/post-videos.md.
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export const viewport = { width: 1728, height: 1117 }
export const deviceScaleFactor = 2
export const dimensions = [
  viewport.width * deviceScaleFactor,
  viewport.height * deviceScaleFactor,
]
// The captioned clip shows the top 3456 x 1914 of a frame; the caption bar fills the bottom 320px.
export const exportCrop = [0, 0, 3456, 1914]

export function round3(value) {
  return Math.round(value * 1000) / 1000
}

export class FrameRecorder {
  constructor(framesDir, workDir) {
    this.framesDir = framesDir
    this.workDir = workDir
    this.entries = []
    this.elapsedSec = 0
    this.sceneStartMs = null
  }

  now() {
    const live =
      this.sceneStartMs !== null ? (performance.now() - this.sceneStartMs) / 1000 : 0
    return round3(this.elapsedSec + live)
  }

  async capture(page, actions) {
    let complete = false
    const sceneFrames = []
    this.sceneStartMs = performance.now()

    const results = await Promise.allSettled([
      (async () => {
        try {
          await actions()
        } finally {
          complete = true
        }
      })(),
      (async () => {
        do {
          const started = performance.now()
          const file = `frame-${this.entries.length + sceneFrames.length}.png`
          const png = await page.screenshot({ type: 'png', scale: 'device' })
          if (
            png.readUInt32BE(16) !== dimensions[0] ||
            png.readUInt32BE(20) !== dimensions[1]
          ) {
            throw new Error(
              `Expected ${dimensions.join('x')} frame, got ${png.readUInt32BE(16)}x${png.readUInt32BE(20)}.`,
            )
          }
          await writeFile(path.join(this.framesDir, file), png)
          sceneFrames.push({ file, started })
          await delay(Math.max(0, 100 - (performance.now() - started)))
        } while (!complete)
      })(),
    ])

    this.sceneStartMs = null
    const failure = results.find((result) => result.status === 'rejected')
    if (failure) throw failure.reason
    if (sceneFrames.length < 2) {
      throw new Error('Not enough frames captured for scene.')
    }

    const sceneEnd = performance.now()
    for (let i = 0; i < sceneFrames.length; i += 1) {
      const current = sceneFrames[i]
      const nextTime = sceneFrames[i + 1]?.started ?? sceneEnd
      const duration = Math.max(0.033, Math.min(0.5, (nextTime - current.started) / 1000))
      this.entries.push({ file: current.file, duration })
      this.elapsedSec += duration
    }
  }

  async exportVideo(filename) {
    const last = this.entries.at(-1)
    if (!last) throw new Error('No frames to export.')
    const lines = this.entries.map(
      ({ file, duration }) => `file '${file}'\nduration ${duration.toFixed(4)}`,
    )
    lines.push(`file '${last.file}'`)
    const concatPath = path.join(this.framesDir, 'frames.txt')
    await writeFile(concatPath, lines.join('\n') + '\n')

    const videoPath = path.join(this.workDir, filename)
    execFileSync(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-f',
        'concat',
        '-safe',
        '1',
        '-i',
        concatPath,
        '-an',
        '-r',
        '30',
        // Convert and tag as BT.709 so HyperFrames (Chrome) decodes the colours
        // the screenshots had; untagged video comes out shifted.
        '-vf',
        'scale=out_color_matrix=bt709:out_range=tv',
        '-colorspace',
        'bt709',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-color_range',
        'tv',
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '14',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        videoPath,
      ],
      { stdio: 'inherit' },
    )
    console.log(
      `${filename}: ${this.entries.length} native frames, ${this.elapsedSec.toFixed(2)}s at ${dimensions.join(' x ')}`,
    )
  }
}

export async function withRecorder(workDir, filename, fn) {
  const framesDir = await mkdtemp(path.join(tmpdir(), 'content-video-frames-'))
  try {
    const recorder = new FrameRecorder(framesDir, workDir)
    const result = await fn(recorder)
    await recorder.exportVideo(filename)
    const videoPath = path.join(workDir, filename)
    const probed = JSON.parse(
      execFileSync(
        'ffprobe',
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', videoPath],
        { encoding: 'utf8' },
      ),
    )
    const maxEnd = round3(Math.max(0.1, Number(probed.format.duration) - 0.05))
    const segments = result.segments.map(([start, end, text, crop]) => [
      round3(Math.min(start, maxEnd - 0.05)),
      round3(Math.min(end, maxEnd)),
      text,
      crop,
    ])
    return { ...result, segments, duration: maxEnd }
  } finally {
    await rm(framesDir, { recursive: true, force: true })
  }
}
