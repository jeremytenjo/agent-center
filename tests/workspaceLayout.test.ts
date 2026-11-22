import assert from 'node:assert/strict'
import test from 'node:test'

import {
  getPersistablePreviewUrl,
  readWorkspaceLayout,
} from '../src/pages/WorkspacePage/utils/workspaceLayout'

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

test('only settled website preview addresses are saved for restoration', () => {
  assert.deepEqual(
    getPersistablePreviewUrl({
      url: 'https://example.com/search?q=test',
      loading: false,
      project: false,
    }),
    { url: 'https://example.com/search?q=test' },
  )
  assert.deepEqual(
    getPersistablePreviewUrl({ url: 'about:blank', loading: false, project: false }),
    { url: 'about:blank' },
  )
  assert.deepEqual(
    getPersistablePreviewUrl({ url: '', loading: false, project: false }),
    { url: null },
  )
  assert.deepEqual(
    getPersistablePreviewUrl({
      url: 'https://example.com',
      loading: true,
      project: false,
    }),
    { url: null },
  )
  assert.deepEqual(
    getPersistablePreviewUrl({
      url: 'https://example.com',
      loading: false,
      project: true,
    }),
    { url: null },
  )
  assert.deepEqual(
    getPersistablePreviewUrl({ url: 'file:///secret', loading: false, project: false }),
    { url: null },
  )
})
