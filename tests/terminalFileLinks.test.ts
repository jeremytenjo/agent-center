import assert from 'node:assert/strict'
import test from 'node:test'

import { findTerminalFileLinks } from '../src/modules/workspace/ui/WorkspaceTerminal/terminalFileLinks/terminalFileLinks'

test('extracts relative file paths with line and column numbers', () => {
  const line =
    "integrations/Fanvue/scripts/fanvueApi/fanvueFetch/fanvueFetch.ts:165:16 - error TS7023: 'attemptFanvueFetch'"
  const matches = findTerminalFileLinks({ lineText: line })
  assert.equal(matches.length, 1)
  assert.deepEqual(matches[0], {
    startX: 1,
    endX: 71,
    raw: 'integrations/Fanvue/scripts/fanvueApi/fanvueFetch/fanvueFetch.ts:165:16',
    path: 'integrations/Fanvue/scripts/fanvueApi/fanvueFetch/fanvueFetch.ts',
    line: 165,
    column: 16,
  })
})

test('strips workspace root from file:// URLs and ignores http URLs', () => {
  const line =
    'at load (file:///Users/me/repo/src/hooks.mjs:42:40) see https://github.com/org/repo/blob/main/README.md'
  const matches = findTerminalFileLinks({
    lineText: line,
    rootPath: '/Users/me/repo',
  })
  assert.equal(matches.length, 1)
  assert.equal(matches[0]?.path, 'src/hooks.mjs')
  assert.equal(matches[0]?.line, 42)
  assert.equal(matches[0]?.column, 40)
})
