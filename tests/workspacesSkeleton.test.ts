import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'

import { WorkspacesSkeletonRows } from '../src/modules/workspace/ui/WorkspacesSkeleton/WorkspacesSkeleton'

test('the workspaces loading shape renders the requested rows and columns', () => {
  const markup = renderToStaticMarkup(WorkspacesSkeletonRows({ rows: 3 }))
  assert.equal((markup.match(/<tr/g) ?? []).length, 3)
  assert.equal((markup.match(/data-slot="skeleton"/g) ?? []).length, 15)
  assert.match(markup, /aria-hidden="true"/)
})
