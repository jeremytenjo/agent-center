const PASSTHROUGH_VALUES =
  /^(inherit|initial|unset|currentcolor|windowtext|transparent|none)$/i
const DARK_NEUTRAL_NAMES = /^(black|gr[ae]y|dimgr[ae]y|darkslategr[ae]y)$/i
const WHITE_NAMES = /^(white|window)$/i

/** The red, green and blue channels (0–255) of a hex or rgb() color, when it is one. */
function parseRgb(value: string): [number, number, number] | undefined {
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value)?.[1]
  if (hex) {
    const full =
      hex.length <= 4
        ? hex
            .slice(0, 3)
            .split('')
            .map((digit) => digit + digit)
            .join('')
        : hex.slice(0, 6)
    if (full.length !== 6) return undefined
    return [0, 2, 4].map((start) => parseInt(full.slice(start, start + 2), 16)) as [
      number,
      number,
      number,
    ]
  }
  const rgb = /^rgba?\(([^)]*)\)$/i.exec(value)?.[1]
  if (!rgb) return undefined
  const channels = rgb
    .split(/[\s,/]+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((part) =>
      part.endsWith('%') ? (parseFloat(part) / 100) * 255 : parseFloat(part),
    )
  if (channels.length !== 3 || channels.some((channel) => Number.isNaN(channel))) {
    return undefined
  }
  return channels as [number, number, number]
}

function clean(value: string): string {
  return value
    .replace(/!important/i, '')
    .trim()
    .replace(/^["']|["']$/g, '')
}

/**
 * Whether a text color is the default ink a mail client paints (black or a
 * dark gray), which dark mode can safely replace with the app's text color.
 */
export function isNeutralTextColor(props: { value: string }): { neutral: boolean } {
  const value = clean(props.value)
  if (PASSTHROUGH_VALUES.test(value) || DARK_NEUTRAL_NAMES.test(value)) {
    return { neutral: true }
  }
  const rgb = parseRgb(value)
  if (!rgb) return { neutral: false }
  const max = Math.max(...rgb)
  const min = Math.min(...rgb)
  return { neutral: max - min <= 24 && max <= 160 }
}

/**
 * Whether a background is the default page (none, transparent or white),
 * which dark mode can safely drop.
 */
export function isNeutralBackground(props: { value: string }): { neutral: boolean } {
  const value = clean(props.value)
  if (PASSTHROUGH_VALUES.test(value) || WHITE_NAMES.test(value)) {
    return { neutral: true }
  }
  const rgb = parseRgb(value)
  return { neutral: Boolean(rgb && rgb.every((channel) => channel >= 250)) }
}
