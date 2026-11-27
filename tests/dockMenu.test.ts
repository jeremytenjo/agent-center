import assert from 'node:assert/strict'
import test from 'node:test'

import { buildDockMenu } from '../desktop/buildDockMenu/buildDockMenu'

test('lists all registered projects in the Dock menu and opens clicked projects', () => {
  const actions: string[] = []
  const { items } = buildDockMenu({
    projects: [
      { name: 'agent-center', path: '/dev/agent-center', available: true },
      { name: 'avatary', path: '/dev/avatary', available: true },
      { name: 'archived-app', path: '/dev/archived-app', available: false },
    ],
    openProject: (directory) => actions.push(`open:${directory}`),
    showProjects: () => actions.push('show-projects'),
  })

  assert.deepEqual(
    items.map((item) => ({
      label: item.label,
      type: item.type,
      enabled: item.enabled,
    })),
    [
      { label: 'Projects', type: undefined, enabled: false },
      { label: 'agent-center', type: undefined, enabled: true },
      { label: 'avatary', type: undefined, enabled: true },
      { label: 'archived-app', type: undefined, enabled: false },
      { label: undefined, type: 'separator', enabled: undefined },
      { label: 'Show Projects', type: undefined, enabled: undefined },
    ],
  )

  items.find((item) => item.label === 'avatary')?.click?.()
  items.find((item) => item.label === 'Show Projects')?.click?.()
  assert.deepEqual(actions, ['open:/dev/avatary', 'show-projects'])
})

test('shows a placeholder when no projects have been added yet', () => {
  const { items } = buildDockMenu({
    projects: [],
    openProject: () => undefined,
    showProjects: () => undefined,
  })

  assert.equal(items[1]?.label, 'No projects yet')
  assert.equal(items[1]?.enabled, false)
})
