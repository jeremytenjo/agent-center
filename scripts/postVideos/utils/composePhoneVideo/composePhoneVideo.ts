import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

import {
  ENCODE_ARGS,
  OUTPUT,
  prepareComposition,
} from '../prepareComposition/prepareComposition'
import type { ScreencastFrame } from '../recordScreencast/recordScreencast'

/** An alpha expression for a rounded rectangle of w x h with corner radius r, antialiased. */
const roundedRect = (props: { width: number; height: number; radius: number }) => {
  const { width, height, radius } = props
  const dx = `max(max(${radius}-X\\,X-${width - 1 - radius})\\,0)`
  const dy = `max(max(${radius}-Y\\,Y-${height - 1 - radius})\\,0)`
  return `255*clip(${radius}-hypot(${dx}\\,${dy})+0.5\\,0\\,1)`
}

/** Renders one still image from an ffmpeg source and filter. */
const still = (props: { source: string; filter: string; file: string }) =>
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    props.source,
    '-vf',
    props.filter,
    '-frames:v',
    '1',
    props.file,
  ])

/**
 * Turns screencast frames of the app's phone layout into a 1920x1080 MP4 of a
 * phone standing on a macOS wallpaper: the real screen inside a plain rounded
 * device body, with a soft shadow.
 */
export async function composePhoneVideo(props: {
  frames: ScreencastFrame[]
  endedAt: number
  /** The screen's size in device pixels. */
  screen: { width: number; height: number }
  output: string
  workDirectory: string
  wallpaper?: string
  trimStart?: number
}): Promise<{ video: string }> {
  const { wallpaper, list, length } = await prepareComposition(props)

  // The phone stands 88% of the frame tall, centered.
  const screenHeight = Math.round((OUTPUT.height * 0.88) / 2) * 2
  const screenWidth =
    Math.round(((props.screen.width / props.screen.height) * screenHeight) / 2) * 2
  const bezel = 14
  const radius = Math.round(screenWidth * 0.13)
  const body = { width: screenWidth + bezel * 2, height: screenHeight + bezel * 2 }
  const x = (OUTPUT.width - body.width) / 2
  const y = Math.round((OUTPUT.height - body.height) / 2 / 2) * 2
  const shadowPad = 120

  const mask = join(props.workDirectory, 'phone-mask.png')
  still({
    source: `color=black:s=${screenWidth}x${screenHeight}`,
    filter: `format=gray,geq=lum='${roundedRect({ width: screenWidth, height: screenHeight, radius })}'`,
    file: mask,
  })
  // A near-black body with a thin lighter rim, like a phone's frame.
  const outer = roundedRect({ ...body, radius: radius + bezel })
  // Inside the 2px rim: the same rounded rectangle, inset by 2px.
  const inside = `gt(${roundedRect({
    width: body.width - 4,
    height: body.height - 4,
    radius: radius + bezel - 2,
  })
    .replaceAll('X', '(X-2)')
    .replaceAll('Y', '(Y-2)')}\\,128)`
  const bodyFile = join(props.workDirectory, 'phone-body.png')
  still({
    source: `color=black:s=${body.width}x${body.height}`,
    filter: `format=rgba,geq=r='if(${inside}\\,14\\,92)':g='if(${inside}\\,14\\,92)':b='if(${inside}\\,16\\,96)':a='${outer}'`,
    file: bodyFile,
  })

  const filter = [
    `[1:v]scale=${OUTPUT.width}:${OUTPUT.height}:force_original_aspect_ratio=increase,crop=${OUTPUT.width}:${OUTPUT.height},format=rgba[bg]`,
    `[2:v]format=rgba,split=2[bodyA][bodyB]`,
    `[bodyA]alphaextract,pad=${body.width + shadowPad * 2}:${body.height + shadowPad * 2}:${shadowPad}:${shadowPad}:black,gblur=sigma=30,lutyuv=y=val*0.6[shadowAlpha]`,
    `color=black:s=${body.width + shadowPad * 2}x${body.height + shadowPad * 2}:d=${length.toFixed(3)},format=rgba[shadowColor]`,
    `[shadowColor][shadowAlpha]alphamerge[shadow]`,
    `[0:v]fps=${OUTPUT.fps},scale=${screenWidth}:${screenHeight}:flags=lanczos,format=rgba[page]`,
    `[3:v]format=gray[mask]`,
    `[page][mask]alphamerge[screen]`,
    `[bodyB][screen]overlay=${bezel}:${bezel}:shortest=1[phone]`,
    `[bg][shadow]overlay=${x - shadowPad}:${y - shadowPad + 16}[shadowed]`,
    `[shadowed][phone]overlay=${x}:${y}:shortest=1,format=yuv420p[out]`,
  ].join(';')

  const looped = (file: string) => ['-loop', '1', '-t', length.toFixed(3), '-i', file]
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
      ...looped(wallpaper),
      ...looped(bodyFile),
      ...looped(mask),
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
