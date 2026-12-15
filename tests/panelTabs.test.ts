import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyHiddenPanels,
  panelTabOptions,
} from '../src/pages/WorkspacePage/utils/panelTabs/panelTabs'

const panel = (id: string, label?: string) => ({
  id,
  label,
  title: id,
  content: null,
})
const panels = [
  panel('main', 'Browser'),
  panel('feature'),
  panel('notes', 'Notes'),
  panel('settings', 'Project Settings'),
]

test('hidden panels leave the dock, except Browser, the feature panel and a routed panel', () => {
  const hiddenIds = (activePanel?: string) =>
    applyHiddenPanels({
      panels,
      hidden: ['main', 'feature', 'notes', 'settings'],
      activePanel,
    })
      .filter((item) => item.hidden)
      .map((item) => item.id)
  assert.deepEqual(hiddenIds(), ['notes', 'settings'])
  assert.deepEqual(hiddenIds('settings'), ['notes'])
})

test('the Panel Tabs menu offers every tab but the feature panel, with Browser locked', () => {
  assert.deepEqual(panelTabOptions({ panels }), [
    { id: 'main', label: 'Browser', locked: true },
    { id: 'notes', label: 'Notes' },
    { id: 'settings', label: 'Project Settings' },
  ])
})
