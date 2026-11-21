import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { buildTrayMenu } = require('../desktop/tray/tray.cjs') as { buildTrayMenu: (props: Record<string, unknown>) => { label?: string; submenu?: { label: string; click: () => void }[]; click?: () => void }[] }

test('lists projects and controls the current agent preview server', () => {
  const actions: string[] = []
  const menu = buildTrayMenu({
    projects: [{ name: 'Project', path: '/project', available: true }],
    previews: [{ key: 'agent', label: 'Agent', port: 8888, state: 'running' }],
    currentProject: 'Project', serverRunning: true,
    showWindow: () => actions.push('show'), openProject: (path: string) => actions.push(path),
    controlPreview: (key: string, action: string) => actions.push(`${key}:${action}`), quit: () => actions.push('quit'),
  })
  menu.find((item) => item.label === 'Project')?.click?.()
  menu.find((item) => item.label === 'Agent · running · 8888')?.submenu?.[0]?.click()
  assert.deepEqual(actions, ['/project', 'agent:stop'])
})
