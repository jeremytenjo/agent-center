import assert from 'node:assert/strict'
import test from 'node:test'

import { sameProjectRelativePath } from '../src/modules/workspace/lib/workspaceProjectFile/workspaceProjectFile'

test('matches project file paths written with different roots', () => {
  assert.equal(
    sameProjectRelativePath('agent-center.config.ts', 'agent-center.config.ts'),
    true,
  )
  assert.equal(
    sameProjectRelativePath(
      'integrations/agent-center/agent-center.config.ts',
      'agent-center.config.ts',
    ),
    true,
  )
  assert.equal(sameProjectRelativePath('src/app.ts', 'agent-center.config.ts'), false)
})
