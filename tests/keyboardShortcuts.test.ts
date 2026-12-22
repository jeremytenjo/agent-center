import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  DEFAULT_KEYBOARD_SHORTCUTS,
  bindingFromKeyboardEvent,
  codeInspectorHotKeys,
  formatShortcut,
  resolveKeyboardShortcuts,
  shortcutConflict,
  shortcutKeycaps,
} from '../src/utils/navigation/keyboardShortcuts/keyboardShortcuts'
import {
  readKeyboardShortcuts,
  writeKeyboardShortcuts,
} from '../src/core/repositories/keyboardShortcuts/keyboardShortcuts'
import { keyboardShortcutsResponseSchema } from '../src/schemas/keyboardShortcut.schema'

const event = (
  props: Partial<
    Pick<KeyboardEvent, 'code' | 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>
  >,
) => ({
  code: '',
  key: '',
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...props,
})

test('uses defaults and applies per-action overrides, including disabled shortcuts', () => {
  assert.deepEqual(resolveKeyboardShortcuts({ overrides: {} }), {
    ...DEFAULT_KEYBOARD_SHORTCUTS,
  })
  assert.deepEqual(
    resolveKeyboardShortcuts({
      overrides: { 'toggle-agents': 'alt+g', refresh: '', unknown: 'mod+x' },
    }),
    {
      ...DEFAULT_KEYBOARD_SHORTCUTS,
      'toggle-agents': 'alt+g',
      refresh: '',
    },
  )
})

test('builds canonical bindings from keyboard events', () => {
  assert.equal(
    bindingFromKeyboardEvent({
      event: event({ code: 'KeyN', key: 'N', metaKey: true, shiftKey: true }),
    }),
    'mod+shift+n',
  )
  assert.equal(
    bindingFromKeyboardEvent({
      event: event({ code: 'KeyB', key: 'b', ctrlKey: true }),
    }),
    'mod+b',
  )
  assert.equal(
    bindingFromKeyboardEvent({
      event: event({ code: 'Comma', key: ',', metaKey: true }),
    }),
    'mod+,',
  )
  assert.equal(
    bindingFromKeyboardEvent({
      event: event({ code: 'KeyG', key: 'g', altKey: true }),
    }),
    'alt+g',
  )
  assert.equal(
    bindingFromKeyboardEvent({ event: event({ code: 'KeyB', key: 'b' }) }),
    null,
  )
  assert.equal(
    bindingFromKeyboardEvent({
      event: event({ code: 'KeyB', key: 'B', shiftKey: true }),
    }),
    null,
  )
  assert.equal(
    bindingFromKeyboardEvent({
      event: event({ code: 'ShiftLeft', key: 'Shift' }),
    }),
    null,
  )
  assert.equal(
    bindingFromKeyboardEvent({
      event: event({ code: 'ShiftLeft', key: 'Shift', shiftKey: true }),
      modifiersOnly: true,
    }),
    null,
  )
  assert.equal(
    bindingFromKeyboardEvent({
      event: event({
        code: 'MetaLeft',
        key: 'Meta',
        metaKey: true,
        shiftKey: true,
      }),
      modifiersOnly: true,
    }),
    'mod+shift',
  )
})

test('formats shortcuts for macOS and other platforms', () => {
  assert.equal(formatShortcut({ binding: 'mod+shift+n', mac: true }), '⇧⌘N')
  assert.equal(formatShortcut({ binding: 'alt+g', mac: true }), '⌥G')
  assert.equal(formatShortcut({ binding: 'mod+,', mac: true }), '⌘,')
  assert.equal(formatShortcut({ binding: 'mod+shift', mac: true }), '⇧⌘')
  assert.equal(formatShortcut({ binding: 'mod+shift', mac: false }), 'Ctrl+Shift')
  assert.equal(formatShortcut({ binding: 'mod+shift+n', mac: false }), 'Ctrl+Shift+N')
  assert.equal(formatShortcut({ binding: '', mac: true }), 'Unassigned')
})

test('converts the inspector binding to preview modifier keys', () => {
  assert.deepEqual(codeInspectorHotKeys({ binding: 'mod+shift', mac: true }), [
    'metaKey',
    'shiftKey',
  ])
  assert.deepEqual(codeInspectorHotKeys({ binding: 'mod+shift', mac: false }), [
    'ctrlKey',
    'shiftKey',
  ])
  assert.deepEqual(codeInspectorHotKeys({ binding: 'alt+shift', mac: true }), [
    'altKey',
    'shiftKey',
  ])
  assert.equal(codeInspectorHotKeys({ binding: '', mac: true }), false)
})

test('detects duplicate bindings without flagging the same action', () => {
  const bindings = resolveKeyboardShortcuts({ overrides: {} })
  assert.equal(
    shortcutConflict({
      bindings,
      actionId: 'new-feature',
      binding: 'mod+b',
    })?.id,
    'toggle-agents',
  )
  assert.equal(
    shortcutConflict({
      bindings,
      actionId: 'toggle-agents',
      binding: 'mod+b',
    }),
    null,
  )
})

test('validates shortcut configs and rejects unknown actions', () => {
  assert.deepEqual(
    keyboardShortcutsResponseSchema.parse({
      shortcuts: { 'toggle-agents': 'alt+g', refresh: '' },
    }),
    { shortcuts: { 'toggle-agents': 'alt+g', refresh: '' } },
  )
  assert.equal(
    keyboardShortcutsResponseSchema.safeParse({
      shortcuts: { unknown: 'alt+g' },
    }).success,
    false,
  )
  assert.equal(
    keyboardShortcutsResponseSchema.safeParse({
      shortcuts: { 'toggle-agents': 'alt+g' },
      extra: true,
    }).success,
    false,
  )
})

test('stores shortcuts per project and falls back to defaults on a broken file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-shortcuts-'))
  try {
    assert.deepEqual(await readKeyboardShortcuts({ root }), { shortcuts: {} })
    await writeKeyboardShortcuts({
      root,
      shortcuts: { 'toggle-agents': 'alt+g' },
    })
    assert.deepEqual(await readKeyboardShortcuts({ root }), {
      shortcuts: { 'toggle-agents': 'alt+g' },
    })
    await writeFile(join(root, '.agent-center', 'keyboard-shortcuts.json'), '{')
    assert.deepEqual(await readKeyboardShortcuts({ root }), { shortcuts: {} })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('named keycaps spell out macOS modifiers and leave other keys alone', () => {
  assert.deepEqual(
    shortcutKeycaps({
      binding: 'mod+alt+shift+ctrl+k',
      mac: true,
      named: true,
    }),
    ['⌥ Option', '⇧ Shift', '⌘ Command', '⌃ Control', 'K'],
  )
  assert.deepEqual(shortcutKeycaps({ binding: 'mod+shift+n', mac: true }), [
    '⇧',
    '⌘',
    'N',
  ])
  assert.deepEqual(shortcutKeycaps({ binding: 'mod+shift+n', mac: false, named: true }), [
    'Ctrl',
    'Shift',
    'N',
  ])
})

test('registers command bar and workspace tab focus shortcuts with unique defaults', () => {
  const bindings = resolveKeyboardShortcuts({ overrides: {} })
  assert.equal(bindings['command-bar'], 'mod+k')
  assert.equal(bindings['focus-tab-browser'], 'mod+1')
  assert.equal(bindings['focus-tab-terminal'], 'mod+2')
  assert.equal(bindings['focus-tab-files'], 'mod+3')
  assert.equal(bindings['focus-tab-source-code'], 'mod+4')
  assert.equal(bindings['focus-tab-npm-scripts'], 'mod+5')
  assert.equal(bindings['focus-tab-settings'], 'mod+6')

  // Every default binding must be unique so no actions conflict out of the box.
  const values = Object.values(bindings)
  assert.equal(new Set(values).size, values.length)

  assert.deepEqual(
    keyboardShortcutsResponseSchema.parse({
      shortcuts: { 'command-bar': 'mod+j', 'focus-tab-terminal': 'alt+t' },
    }),
    { shortcuts: { 'command-bar': 'mod+j', 'focus-tab-terminal': 'alt+t' } },
  )
})
