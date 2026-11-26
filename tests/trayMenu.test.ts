import assert from 'node:assert/strict'
import test from 'node:test'

import { buildTrayMenu, trayCountTitle } from '../desktop/tray/tray'

test('lists projects and controls the current agent preview server', () => {
  const actions: string[] = []
  const menu = buildTrayMenu({
    projects: [{ name: 'Project', path: '/project', available: true }],
    previews: [{ key: 'agent', label: 'Agent', port: 8888, state: 'running' }],
    currentProject: 'Project',
    serverRunning: true,
    showWindow: () => actions.push('show'),
    openProject: (path: string) => actions.push(path),
    controlPreview: (key: string, action: string) => actions.push(`${key}:${action}`),
    quit: () => actions.push('quit'),
  })
  menu.find((item) => item.label === 'Project')?.click?.()
  menu.find((item) => item.label === 'Agent · running · 8888')?.submenu?.[0]?.click?.()
  assert.deepEqual(actions, ['/project', 'agent:stop'])
})

test('the menu bar shows the unread count and hides zero', () => {
  assert.equal(trayCountTitle({ count: 0 }), '')
  assert.equal(trayCountTitle({ count: 7 }), '7')
  assert.equal(trayCountTitle({ count: 120 }), '99+')
})
