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

test('the menu lists running agents and marks the ones using computer use', () => {
  const opened: string[] = []
  const menu = buildTrayMenu({
    projects: [],
    previews: [],
    serverRunning: false,
    showWindow: () => undefined,
    openProject: (path: string) => opened.push(path),
    controlPreview: () => undefined,
    quit: () => undefined,
    runningAgents: [
      {
        project: 'storefront',
        projectPath: '/storefront',
        title: 'Post a demo',
        computerUse: true,
      },
      { project: 'Personal Assistant', title: 'Morning brief', computerUse: false },
    ],
  })
  assert.ok(menu.some((item) => item.label === 'Running agents · 2'))
  const working = menu.find((item) => item.label === 'Post a demo')
  assert.equal(working?.sublabel, 'storefront · Using computer use')
  assert.equal(working?.icon, 'computer-use')
  working?.click?.()
  assert.deepEqual(opened, ['/storefront'])
  const personal = menu.find((item) => item.label === 'Morning brief')
  assert.equal(personal?.sublabel, 'Personal Assistant')
  assert.equal(personal?.icon, undefined)
  assert.equal(personal?.enabled, false)
})

test('the menu has no running agents section while none run', () => {
  const menu = buildTrayMenu({
    projects: [],
    previews: [],
    serverRunning: false,
    showWindow: () => undefined,
    openProject: () => undefined,
    controlPreview: () => undefined,
    quit: () => undefined,
    runningAgents: [],
  })
  assert.ok(!menu.some((item) => item.label?.startsWith('Running agents')))
})

test('the badge leads with the computer use icon while an agent uses it', () => {
  assert.equal(trayCountTitle({ count: 7, computerUse: true }), '🖥 7')
  assert.equal(trayCountTitle({ count: 0, computerUse: true }), '🖥')
  assert.equal(trayCountTitle({ count: 7, computerUse: false }), '7')
})
