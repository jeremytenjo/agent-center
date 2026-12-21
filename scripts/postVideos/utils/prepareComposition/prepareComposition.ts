import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type { ScreencastFrame } from '../recordScreencast/recordScreencast'

/** A stock macOS wallpaper, as every Mac ships it. */
export const DEFAULT_WALLPAPER = '/System/Library/Desktop Pictures/Sonoma.heic'

export const OUTPUT = { width: 1920, height: 1080, fps: 30 }

/**
 * What every composition starts from: the wallpaper as a PNG and an ffmpeg
 * concat list that plays the screencast frames at the times they were painted.
 */
export async function prepareComposition(props: {
  frames: ScreencastFrame[]
  endedAt: number
  output: string
  workDirectory: string
  wallpaper?: string
  /** Seconds of the capture to drop at the start, for example while the app settles. */
  trimStart?: number
}): Promise<{ wallpaper: string; list: string; length: number }> {
  if (props.frames.length === 0) throw new Error('The screencast captured no frames.')
  await mkdir(props.workDirectory, { recursive: true })
  await mkdir(dirname(props.output), { recursive: true })

  const wallpaper = join(props.workDirectory, 'wallpaper.png')
  execFileSync('sips', [
    '-s',
    'format',
    'png',
    props.wallpaper ?? DEFAULT_WALLPAPER,
    '--out',
    wallpaper,
  ])

  const start = props.frames[0].timestamp + (props.trimStart ?? 0)
  const kept = props.frames.filter(
    (frame, index) =>
      frame.timestamp >= start ||
      (props.frames[index + 1]?.timestamp ?? props.endedAt) > start,
  )
  const lines = kept.flatMap((frame, index) => {
    const next = kept[index + 1]?.timestamp ?? props.endedAt
    // Real durations, however short: the fps filter resamples them, and padding a
    // burst of frames would stretch the timeline past the overlays' length.
    const duration = Math.max(next - Math.max(frame.timestamp, start), 0.001)
    return [`file '${frame.file}'`, `duration ${duration.toFixed(4)}`]
  })
  // The concat demuxer ignores the last duration unless the file repeats.
  const list = join(props.workDirectory, 'frames.txt')
  await writeFile(list, `${[...lines, `file '${kept.at(-1)?.file}'`].join('\n')}\n`)
  return { wallpaper, list, length: props.endedAt - start }
}

/** The x264 settings every post video is encoded with. */
export const ENCODE_ARGS = [
  '-r',
  String(OUTPUT.fps),
  '-c:v',
  'libx264',
  '-preset',
  'slow',
  '-crf',
  '18',
  '-movflags',
  '+faststart',
  '-an',
]
