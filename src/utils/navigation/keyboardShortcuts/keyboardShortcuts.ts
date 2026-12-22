import type {
  KeyboardShortcutActionId,
  KeyboardShortcutOverrides,
} from '../../../schemas/keyboardShortcut.schema'

export type KeyboardShortcutAction = {
  id: KeyboardShortcutActionId
  label: string
  description: string
  defaultBinding: string
  desktopOnly?: boolean
}

export const KEYBOARD_SHORTCUTS_PATH = '/api/project/shortcuts'

export const KEYBOARD_SHORTCUT_ACTIONS: KeyboardShortcutAction[] = [
  {
    id: 'command-bar',
    label: 'Command bar',
    description: 'Open or close the global command bar.',
    defaultBinding: 'mod+k',
  },
  {
    id: 'focus-tab-browser',
    label: 'Focus Browser tab',
    description: 'Switch focus to the Browser tab in the workspace.',
    defaultBinding: 'mod+1',
  },
  {
    id: 'focus-tab-terminal',
    label: 'Focus Terminal tab',
    description: 'Switch focus to the Terminal tab in the workspace.',
    defaultBinding: 'mod+2',
  },
  {
    id: 'focus-tab-files',
    label: 'Focus Files tab',
    description: 'Switch focus to the Files tab in the workspace.',
    defaultBinding: 'mod+3',
  },
  {
    id: 'focus-tab-source-code',
    label: 'Focus Source Code tab',
    description: 'Switch focus to the Source Code tab in the workspace.',
    defaultBinding: 'mod+4',
  },
  {
    id: 'focus-tab-npm-scripts',
    label: 'Focus NPM Scripts tab',
    description: 'Switch focus to the NPM Scripts tab in the workspace.',
    defaultBinding: 'mod+5',
  },
  {
    id: 'focus-tab-settings',
    label: 'Focus Project Settings tab',
    description: 'Switch focus to the Project Settings tab in the workspace.',
    defaultBinding: 'mod+6',
  },
  {
    id: 'focus-tab-handoffs',
    label: 'Focus Handoffs tab',
    description: 'Switch focus to the Handoffs tab in the workspace.',
    defaultBinding: 'mod+7',
  },
  {
    id: 'toggle-agents',
    label: 'Toggle agents sidebar',
    description: 'Show or hide the agents sidebar.',
    defaultBinding: 'mod+b',
  },
  {
    id: 'new-feature',
    label: 'New feature',
    description: 'Open the new feature dialog.',
    defaultBinding: 'mod+shift+n',
  },
  {
    id: 'open-workspace',
    label: 'Open workspace',
    description: 'Switch to the project workspace. Desktop app only.',
    defaultBinding: 'mod+shift+o',
    desktopOnly: true,
  },
  {
    id: 'project-home',
    label: 'Project home',
    description: 'Open the project home page.',
    defaultBinding: 'mod+shift+h',
  },
  {
    id: 'open-settings',
    label: 'Project settings',
    description: 'Open the project settings page.',
    defaultBinding: 'mod+,',
  },
  {
    id: 'refresh',
    label: 'Refresh data',
    description: 'Refresh the data shown on the current page.',
    defaultBinding: 'mod+shift+r',
  },
  {
    id: 'code-inspector',
    label: 'Inspect element',
    description:
      'Hold while clicking an element in the preview to open its source in a file tab.',
    defaultBinding: 'mod+shift',
  },
]

export const DEFAULT_KEYBOARD_SHORTCUTS = {
  'command-bar': 'mod+k',
  'focus-tab-browser': 'mod+1',
  'focus-tab-terminal': 'mod+2',
  'focus-tab-files': 'mod+3',
  'focus-tab-source-code': 'mod+4',
  'focus-tab-npm-scripts': 'mod+5',
  'focus-tab-settings': 'mod+6',
  'focus-tab-handoffs': 'mod+7',
  'toggle-agents': 'mod+b',
  'new-feature': 'mod+shift+n',
  'open-workspace': 'mod+shift+o',
  'project-home': 'mod+shift+h',
  'open-settings': 'mod+,',
  refresh: 'mod+shift+r',
  'code-inspector': 'mod+shift',
} satisfies Record<KeyboardShortcutActionId, string>

const namedKeyCodes: Record<string, string> = {
  arrowleft: 'arrowleft',
  arrowright: 'arrowright',
  arrowup: 'arrowup',
  arrowdown: 'arrowdown',
  backspace: 'backspace',
  delete: 'delete',
  end: 'end',
  enter: 'enter',
  escape: 'escape',
  home: 'home',
  insert: 'insert',
  pagedown: 'pagedown',
  pageup: 'pageup',
  space: 'space',
  tab: 'tab',
}

const punctuationCodes: Record<string, string> = {
  backquote: '`',
  backslash: '\\',
  bracketleft: '[',
  bracketright: ']',
  comma: ',',
  equal: '=',
  minus: '-',
  period: '.',
  quote: "'",
  semicolon: ';',
  slash: '/',
}

const keyLabels: Record<string, string> = {
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
  backspace: '⌫',
  delete: '⌦',
  pagedown: 'PgDn',
  pageup: 'PgUp',
  space: 'Space',
  enter: '↵',
  escape: 'Esc',
  tab: 'Tab',
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return true
  const platform = navigator.platform || navigator.userAgent
  return /mac|iphone|ipad|ipod/i.test(platform)
}

function keyFromCode(code: string): string | null {
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toLowerCase()
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5)
  if (/^F\d{1,2}$/.test(code)) return code.toLowerCase()
  const named = namedKeyCodes[code.toLowerCase()]
  if (named) return named
  return punctuationCodes[code.toLowerCase()] ?? null
}

/**
 * Builds the canonical binding for a keydown event. `mod` is the platform
 * primary modifier (Command on macOS, Ctrl elsewhere), so bindings survive a
 * platform switch. Returns null for modifier-only presses, unsupported keys,
 * and bindings without a primary or Alt modifier.
 */
export function bindingFromKeyboardEvent(props: {
  event: Pick<
    KeyboardEvent,
    'code' | 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'
  >
  requireModifier?: boolean
  modifiersOnly?: boolean
}): string | null {
  const modifiers: string[] = []
  if (props.event.metaKey || props.event.ctrlKey) modifiers.push('mod')
  if (props.event.altKey) modifiers.push('alt')
  if (props.event.shiftKey) modifiers.push('shift')
  const hasPrimaryModifier =
    props.event.metaKey || props.event.ctrlKey || props.event.altKey
  if (props.requireModifier !== false && !hasPrimaryModifier) return null
  if (props.modifiersOnly) return modifiers.length ? modifiers.join('+') : null
  const key = keyFromCode(props.event.code)
  if (!key) return null
  return [...modifiers, key].join('+')
}

const modifierNames = new Set(['mod', 'alt', 'shift', 'ctrl', 'meta'])

export function isModifierOnlyBinding(binding: string): boolean {
  if (!binding) return false
  return binding.split('+').every((part) => modifierNames.has(part))
}

export function formatShortcut(props: { binding: string; mac?: boolean }): string {
  if (!props.binding) return 'Unassigned'
  const mac = props.mac ?? isMacPlatform()
  const parts = props.binding.split('+')
  if (parts.every((part) => modifierNames.has(part))) {
    if (mac) {
      return [
        parts.includes('alt') ? '⌥' : '',
        parts.includes('shift') ? '⇧' : '',
        parts.includes('mod') || parts.includes('meta') ? '⌘' : '',
        parts.includes('ctrl') ? '⌃' : '',
      ].join('')
    }
    return [
      parts.includes('mod') || parts.includes('ctrl') ? 'Ctrl' : '',
      parts.includes('alt') ? 'Alt' : '',
      parts.includes('shift') ? 'Shift' : '',
      parts.includes('meta') ? 'Meta' : '',
    ]
      .filter(Boolean)
      .join('+')
  }
  const key = parts.pop() ?? props.binding
  const keyLabel = keyLabels[key] ?? key.toUpperCase()
  if (mac) {
    const prefix = [
      parts.includes('alt') ? '⌥' : '',
      parts.includes('shift') ? '⇧' : '',
      parts.includes('mod') ? '⌘' : '',
    ].join('')
    return `${prefix}${keyLabel}`
  }
  const modifiers = [
    parts.includes('mod') ? 'Ctrl' : '',
    parts.includes('alt') ? 'Alt' : '',
    parts.includes('shift') ? 'Shift' : '',
  ].filter(Boolean)
  return [...modifiers, keyLabel].join('+')
}

const macModifierNames: Record<string, string> = {
  '⌘': 'Command',
  '⌃': 'Control',
  '⌥': 'Option',
  '⇧': 'Shift',
}

/**
 * A binding's parts, rendered as individual keycaps. With `named`, macOS
 * modifier symbols carry their name too (`⌘ Command`).
 */
export function shortcutKeycaps(props: {
  binding: string
  mac?: boolean
  named?: boolean
}): string[] {
  const keycaps = symbolKeycaps(props)
  if (!props.named) return keycaps
  return keycaps.map((key) =>
    macModifierNames[key] ? `${key} ${macModifierNames[key]}` : key,
  )
}

function symbolKeycaps(props: { binding: string; mac?: boolean }): string[] {
  if (!props.binding) return []
  const mac = props.mac ?? isMacPlatform()
  const order = mac
    ? ['alt', 'shift', 'mod', 'meta', 'ctrl']
    : ['mod', 'ctrl', 'alt', 'shift', 'meta']
  const parts = props.binding.split('+')
  const modifiers = parts
    .filter((part) => modifierNames.has(part))
    .sort((left, right) => order.indexOf(left) - order.indexOf(right))
  const key = parts.find((part) => !modifierNames.has(part))
  return [...modifiers, ...(key ? [key] : [])].map((part) => {
    if (part === 'mod') return mac ? '⌘' : 'Ctrl'
    if (part === 'meta') return mac ? '⌘' : 'Meta'
    if (part === 'ctrl') return mac ? '⌃' : 'Ctrl'
    if (part === 'alt') return mac ? '⌥' : 'Alt'
    if (part === 'shift') return mac ? '⇧' : 'Shift'
    return keyLabels[part] ?? part.toUpperCase()
  })
}

/** Convert the inspector binding to the modifier list its preview plugin uses. */
export function codeInspectorHotKeys(props: {
  binding?: string | null
  mac?: boolean
}): Array<'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'> | false {
  const binding = props.binding?.trim() ?? ''
  const mac = props.mac ?? isMacPlatform()
  const hotKeys = new Set<'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>()
  for (const part of binding.split('+')) {
    if (part === 'mod') hotKeys.add(mac ? 'metaKey' : 'ctrlKey')
    else if (part === 'meta') hotKeys.add('metaKey')
    else if (part === 'ctrl') hotKeys.add('ctrlKey')
    else if (part === 'alt') hotKeys.add('altKey')
    else if (part === 'shift') hotKeys.add('shiftKey')
  }
  return hotKeys.size ? [...hotKeys] : false
}

export function resolveKeyboardShortcuts(props: {
  overrides?: KeyboardShortcutOverrides | null
}): Record<KeyboardShortcutActionId, string> {
  const bindings = { ...DEFAULT_KEYBOARD_SHORTCUTS }
  if (!props.overrides) return bindings
  for (const action of KEYBOARD_SHORTCUT_ACTIONS) {
    if (Object.prototype.hasOwnProperty.call(props.overrides, action.id)) {
      bindings[action.id] = props.overrides[action.id] ?? ''
    }
  }
  return bindings
}

export function shortcutConflict(props: {
  bindings: Record<KeyboardShortcutActionId, string>
  actionId: KeyboardShortcutActionId
  binding: string
}): KeyboardShortcutAction | null {
  if (!props.binding) return null
  return (
    KEYBOARD_SHORTCUT_ACTIONS.find(
      (action) =>
        action.id !== props.actionId && props.bindings[action.id] === props.binding,
    ) ?? null
  )
}

let shortcutCaptureActive = false

/** While a shortcut is being recorded, global handlers must stay out of the way. */
export function setShortcutCapture(props: { active: boolean }): void {
  shortcutCaptureActive = props.active
}

export function isShortcutCaptureActive(): boolean {
  return shortcutCaptureActive
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}
