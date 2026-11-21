import assert from 'node:assert/strict'
import test from 'node:test'

import { readWorkspaceLayout } from '../src/pages/WorkspacePage/utils/workspaceLayout'

test('workspace layouts require a versioned dock snapshot', () => {
  const layout = {
    grid: { root: {}, width: 1440, height: 900, orientation: 'HORIZONTAL' },
    panels: { project: { id: 'project' } },
  }
  assert.deepEqual(readWorkspaceLayout({ value: { version: 1, layout } }), { layout })
  assert.equal(readWorkspaceLayout({ value: null }), null)
  assert.equal(readWorkspaceLayout({ value: layout }), null)
  assert.equal(readWorkspaceLayout({ value: { version: 2, layout } }), null)
  assert.equal(
    readWorkspaceLayout({ value: { version: 1, layout: { panels: {} } } }),
    null,
  )
  assert.equal(readWorkspaceLayout({ value: { version: 1, layout: { grid: {} } } }), null)
  assert.equal(readWorkspaceLayout({ value: { version: 1, layout: 'layout' } }), null)
})
