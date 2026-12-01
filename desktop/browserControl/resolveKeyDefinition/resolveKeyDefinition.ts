export type KeyDefinition = {
  key: string
  code: string
  keyCode: number
  /** The character a printable key types. Absent for keys that type nothing. */
  text?: string
  /** CDP modifier bitmask: Alt 1, Control 2, Meta 4, Shift 8. */
  modifiers: number
  /** Editing commands Chromium runs for shortcuts it does not map from raw key events (macOS). */
  commands: string[]
}

const NAMED_KEYS: Record<
  string,
  { key: string; code: string; keyCode: number; text?: string }
> = {
  enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  return: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  esc: { key: 'Escape', code: 'Escape', keyCode: 27 },
  backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
  delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
  space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
  arrowup: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  up: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  arrowdown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  down: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  arrowright: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  home: { key: 'Home', code: 'Home', keyCode: 36 },
  end: { key: 'End', code: 'End', keyCode: 35 },
  pageup: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
  pagedown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
}

const MODIFIER_BITS: Record<string, number> = {
  alt: 1,
  option: 1,
  control: 2,
  ctrl: 2,
  meta: 4,
  cmd: 4,
  command: 4,
  shift: 8,
}

const SHORTCUT_COMMANDS: Record<string, string> = {
  a: 'selectAll',
  c: 'copy',
  v: 'paste',
  x: 'cut',
  z: 'undo',
}

function readBaseKey(props: { name: string; shift: boolean }): {
  key: string
  code: string
  keyCode: number
  text?: string
} {
  const named = NAMED_KEYS[props.name.toLowerCase()]
  if (named) return named
  if (/^f([1-9]|1[0-2])$/i.test(props.name)) {
    const index = Number(props.name.slice(1))
    return { key: `F${index}`, code: `F${index}`, keyCode: 111 + index }
  }
  if ([...props.name].length !== 1) throw new Error(`Unknown key: "${props.name}".`)
  const char = props.shift ? props.name.toUpperCase() : props.name
  const upper = props.name.toUpperCase()
  if (/^[a-z]$/i.test(props.name))
    return { key: char, code: `Key${upper}`, keyCode: upper.charCodeAt(0), text: char }
  if (/^[0-9]$/.test(props.name))
    return {
      key: char,
      code: `Digit${props.name}`,
      keyCode: props.name.charCodeAt(0),
      text: char,
    }
  return { key: char, code: '', keyCode: 0, text: char }
}

/**
 * Reads a key name such as "Enter", "a", "Shift+Tab" or "Meta+a" (Playwright
 * style), plus optional legacy modifier names, into the fields CDP's
 * `Input.dispatchKeyEvent` needs.
 */
export function resolveKeyDefinition(props: { key: string; modifiers?: string[] }): {
  definition: KeyDefinition
} {
  const raw = props.key.trim()
  if (!raw) throw new Error('key is required.')
  // "+" alone, or a combination ending in "+", names the plus key itself.
  const parts =
    raw === '+'
      ? ['+']
      : raw.endsWith('++')
        ? [...raw.slice(0, -2).split('+'), '+']
        : raw.split('+')
  const name = parts[parts.length - 1] ?? ''
  const modifierNames = [...parts.slice(0, -1), ...(props.modifiers ?? [])].map((item) =>
    item.trim().toLowerCase(),
  )
  let modifiers = 0
  modifierNames.forEach((item) => {
    const bit = MODIFIER_BITS[item]
    if (bit === undefined) throw new Error(`Unknown modifier: "${item}".`)
    modifiers |= bit
  })
  const base = readBaseKey({ name, shift: (modifiers & 8) !== 0 })
  const shortcut = (modifiers & 2) !== 0 || (modifiers & 4) !== 0
  const command = shortcut ? SHORTCUT_COMMANDS[name.toLowerCase()] : undefined
  return {
    definition: {
      key: base.key,
      code: base.code,
      keyCode: base.keyCode,
      // A shortcut (Control/Meta held) types nothing.
      ...(base.text !== undefined && !shortcut ? { text: base.text } : {}),
      modifiers,
      commands: command ? [command] : [],
    },
  }
}
