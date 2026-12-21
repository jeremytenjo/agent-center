import { execFileSync } from 'node:child_process'

import {
  ENCODE_ARGS,
  OUTPUT,
  prepareComposition,
} from '../prepareComposition/prepareComposition'
import type { ScreencastFrame } from '../recordScreencast/recordScreencast'

/**
 * Turns screencast frames of the real app into a 1920x1080 MP4 of a macOS window
 * on a macOS wallpaper. The window's rounded corners and its traffic lights come
 * from a real screenshot of the same window (`windowShot`, from `screencapture
 * -l`), because the screencast holds only the page.
 */
export async function composeMacVideo(props: {
  frames: ScreencastFrame[]
  endedAt: number
  /** The native window screenshot (RGBA, device pixels, no shadow). */
  windowShot: { file: string; width: number; height: number; scale: number }
  output: string
  workDirectory: string
  wallpaper?: string
  /** Seconds of the capture to drop at the start, for example while the app settles. */
  trimStart?: number
}): Promise<{ video: string }> {
  const { wallpaper, list, length } = await prepareComposition(props)

  // The window fills 80% of the frame width, centered, as a window on a desktop.
  const windowWidth = Math.round((OUTPUT.width * 0.8) / 2) * 2
  const windowHeight =
    Math.round(((props.windowShot.height / props.windowShot.width) * windowWidth) / 2) * 2
  const x = (OUTPUT.width - windowWidth) / 2
  const y = Math.round((OUTPUT.height - windowHeight) / 2 / 2) * 2
  const shadowPad = 120
  // The traffic lights sit at the window's top left (trafficLightPosition 14, 9).
  const lights = {
    width: Math.round(76 * props.windowShot.scale),
    height: Math.round(30 * props.windowShot.scale),
  }
  const { width, height } = props.windowShot

  const filter = [
    `[1:v]scale=${OUTPUT.width}:${OUTPUT.height}:force_original_aspect_ratio=increase,crop=${OUTPUT.width}:${OUTPUT.height},format=rgba[bg]`,
    `[2:v]format=rgba,split=3[shotA][shotB][shotC]`,
    `[shotA]alphaextract[mask]`,
    `[shotB]crop=${lights.width}:${lights.height}:0:0[lights]`,
    `[shotC]alphaextract,scale=${windowWidth}:${windowHeight},pad=${windowWidth + shadowPad * 2}:${windowHeight + shadowPad * 2}:${shadowPad}:${shadowPad}:black,gblur=sigma=34,lutyuv=y=val*0.62[shadowAlpha]`,
    `color=black:s=${windowWidth + shadowPad * 2}x${windowHeight + shadowPad * 2}:d=${length.toFixed(3)},format=rgba[shadowColor]`,
    `[shadowColor][shadowAlpha]alphamerge[shadow]`,
    `[0:v]fps=${OUTPUT.fps},scale=${width}:${height}:flags=lanczos,format=rgba[page]`,
    `[page][lights]overlay=0:0:shortest=1[chrome]`,
    `[chrome][mask]alphamerge,scale=${windowWidth}:${windowHeight}:flags=lanczos[window]`,
    `[bg][shadow]overlay=${x - shadowPad}:${y - shadowPad + 18}[shadowed]`,
    `[shadowed][window]overlay=${x}:${y}:shortest=1,format=yuv420p[out]`,
  ].join(';')

  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      list,
      '-loop',
      '1',
      '-t',
      length.toFixed(3),
      '-i',
      wallpaper,
      '-loop',
      '1',
      '-t',
      length.toFixed(3),
      '-i',
      props.windowShot.file,
      '-filter_complex',
      filter,
      '-map',
      '[out]',
      ...ENCODE_ARGS,
      props.output,
    ],
    { stdio: 'inherit' },
  )
  return { video: props.output }
}
