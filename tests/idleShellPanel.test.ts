import assert from 'node:assert/strict'
import test from 'node:test'

import { idleShellPanel } from '../src/modules/workspace/ui/WorkspaceTerminal/utils/idleShellPanel/idleShellPanel'

test('the dev command takes over the first shell that has nothing running', () => {
  const panels = [
    { id: 'terminal-default', params: { defaultTitle: 'Terminal 1' } },
    { id: 'second', params: { defaultTitle: 'Terminal 2' } },
  ]
  assert.equal(idleShellPanel({ panels, activities: [] }).panelId, 'terminal-default')
  // Back at its prompt after a command finished.
  assert.equal(
    idleShellPanel({
      panels,
      activities: [{ panelId: 'terminal-default', title: null }],
    }).panelId,
    'terminal-default',
  )
  assert.equal(
    idleShellPanel({
      panels,
      activities: [{ panelId: 'terminal-default', title: 'vim' }],
    }).panelId,
    'second',
  )
})

test('script, command, and preview tabs are never taken over', () => {
  assert.equal(
    idleShellPanel({
      panels: [
        { id: 'a', params: { script: 'build', command: 'npm run build' } },
        { id: 'b', params: { command: 'ls' } },
        { id: 'preview-dev', params: { preview: true } },
      ],
      activities: [],
    }).panelId,
    null,
  )
  assert.equal(
    idleShellPanel({
      panels: [{ id: 'only', params: {} }],
      activities: [{ panelId: 'only', title: 'node' }],
    }).panelId,
    null,
  )
})
