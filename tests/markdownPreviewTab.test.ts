import assert from 'node:assert/strict'
import test from 'node:test'
import type { IDockviewPanel } from 'dockview-react'

import { tabMenuItems } from '../src/pages/WorkspacePage/utils/workspaceDockTabs/workspaceDockTabs'

const fakePanel = (id: string, params: Record<string, unknown>) => {
  const panel = {
    id,
    params,
    api: {
      updateParameters: (next: Record<string, unknown>) => {
        panel.params = next
      },
    },
  }
  return panel as unknown as IDockviewPanel & { params: Record<string, unknown> }
}

const labels = (panel: IDockviewPanel) =>
  tabMenuItems({ panel, workspaceId: 'main', togglePin: () => undefined }).map((item) =>
    typeof item === 'string' ? item : 'label' in item ? item.label : '',
  )

const run = (panel: IDockviewPanel, label: string) => {
  const item = tabMenuItems({
    panel,
    workspaceId: 'main',
    togglePin: () => undefined,
  }).find(
    (candidate) =>
      typeof candidate !== 'string' && 'label' in candidate && candidate.label === label,
  ) as { action: () => void }
  item.action()
}

test('a Markdown file tab switches between preview and source from its menu', () => {
  const panel = fakePanel('file:plans/M0.3.md', { path: 'plans/M0.3.md' })
  assert.equal(labels(panel)[0], 'Show preview')
  run(panel, 'Show preview')
  assert.equal(panel.params.preview, true)
  assert.equal(labels(panel)[0], 'Show source')
  run(panel, 'Show source')
  assert.equal(panel.params.preview, undefined)
})

test('other tabs offer no preview', () => {
  assert.ok(
    !labels(fakePanel('file:src/app.ts', { path: 'src/app.ts' })).includes(
      'Show preview',
    ),
  )
  assert.ok(!labels(fakePanel('project', {})).includes('Show preview'))
})
