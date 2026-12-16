import type { HoldModifier } from '../projectWheelTypes'

type Modifier = 'CommandOrControl' | 'Command' | 'Control' | 'Alt' | 'Shift'

const MODIFIER_ORDER: Modifier[] = [
  'CommandOrControl',
  'Command',
  'Control',
  'Alt',
  'Shift',
]

const MODIFIER_ALIASES: Record<string, Modifier> = {
  commandorcontrol: 'CommandOrControl',
  cmdorctrl: 'CommandOrControl',
  command: 'Command',
  cmd: 'Command',
  super: 'Command',
  meta: 'Command',
  control: 'Control',
  ctrl: 'Control',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
}

const NAMED_KEYS: Record<string, string> = {
  tab: 'Tab',
  space: 'Space',
  enter: 'Enter',
  return: 'Enter',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  plus: 'Plus',
}

const PUNCTUATION = ['`', '-', '=', '[', ']', '\\', ';', "'", ',', '.', '/']

/** `KeyboardEvent.code` values, which ignore the layout and Option's characters. */
const CODE_KEYS: Record<string, string> = {
  Tab: 'Tab',
  Space: 'Space',
  Enter: 'Enter',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
}

function normalizeKey(token: string): string | null {
  if (/^[a-z0-9]$/i.test(token)) return token.toUpperCase()
  if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(token)) return token.toUpperCase()
  if (PUNCTUATION.includes(token)) return token
  return NAMED_KEYS[token.toLowerCase()] ?? null
}

/**
 * Validates a global shortcut in Electron's accelerator format and returns it in
 * a canonical order. It needs a key and Command, Control or Option, so it can
 * never take over plain typing.
 */
export function parseAccelerator(props: { accelerator: string }): {
  accelerator: string | null
  error?: string
} {
  const tokens = props.accelerator.split('+').map((token) => token.trim())
  if (tokens.length < 2 || tokens.some((token) => !token))
    return { accelerator: null, error: 'Use a modifier and a key, such as Option+Tab.' }
  const key = normalizeKey(tokens[tokens.length - 1]!)
  if (!key) return { accelerator: null, error: 'That key cannot be used in a shortcut.' }
  const modifiers = tokens
    .slice(0, -1)
    .map((token) => MODIFIER_ALIASES[token.toLowerCase()])
  if (modifiers.some((modifier) => !modifier))
    return {
      accelerator: null,
      error: 'Use Command, Control, Option or Shift as modifiers.',
    }
  const unique = new Set(modifiers as Modifier[])
  if (unique.size !== modifiers.length)
    return { accelerator: null, error: 'A modifier appears twice.' }
  if (![...unique].some((modifier) => modifier !== 'Shift'))
    return { accelerator: null, error: 'Include Command, Control or Option.' }
  return {
    accelerator: [...MODIFIER_ORDER.filter((modifier) => unique.has(modifier)), key].join(
      '+',
    ),
  }
}

/** The modifiers the person holds while the wheel is open. */
export function acceleratorHoldModifiers(props: {
  accelerator: string
  platform: string
}): { modifiers: HoldModifier[] } {
  const { accelerator } = parseAccelerator({ accelerator: props.accelerator })
  if (!accelerator) return { modifiers: [] }
  const map: Record<Modifier, HoldModifier> = {
    CommandOrControl: props.platform === 'darwin' ? 'meta' : 'control',
    Command: 'meta',
    Control: 'control',
    Alt: 'alt',
    Shift: 'shift',
  }
  return {
    modifiers: accelerator
      .split('+')
      .slice(0, -1)
      .map((token) => map[token as Modifier]),
  }
}

/** The accelerator a key press records, or null while only modifiers are down. */
export function acceleratorFromKeyEvent(props: {
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}): { accelerator: string | null; error?: string } {
  const key = /^Key[A-Z]$/.test(props.code)
    ? props.code.slice(3)
    : /^Digit[0-9]$/.test(props.code)
      ? props.code.slice(5)
      : /^F([1-9]|1[0-9]|2[0-4])$/.test(props.code)
        ? props.code
        : CODE_KEYS[props.code]
  if (!key) return { accelerator: null }
  return parseAccelerator({
    accelerator: [
      ...(props.metaKey ? ['Command'] : []),
      ...(props.ctrlKey ? ['Control'] : []),
      ...(props.altKey ? ['Alt'] : []),
      ...(props.shiftKey ? ['Shift'] : []),
      key,
    ].join('+'),
  })
}

/** Readable key names for a shortcut, as macOS labels its keys. */
export function acceleratorLabels(props: { accelerator: string; isMac: boolean }): {
  labels: string[]
} {
  const names: Record<string, string> = props.isMac
    ? {
        CommandOrControl: 'Command',
        Command: 'Command',
        Control: 'Control',
        Alt: 'Option',
        Shift: 'Shift',
      }
    : {
        CommandOrControl: 'Ctrl',
        Command: 'Super',
        Control: 'Ctrl',
        Alt: 'Alt',
        Shift: 'Shift',
      }
  return {
    labels: props.accelerator
      .split('+')
      .map((token) => names[token] ?? (token === 'Plus' ? '+' : token)),
  }
}
