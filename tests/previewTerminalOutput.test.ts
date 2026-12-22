import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { visibleOutputLines } from '../src/modules/workspace/lib/previewTerminalOutput/previewTerminalOutput'

test('preview output keeps the last non-blank rendered rows', () => {
  const rows = [
    '❯ npm run dev; exit   ',
    '',
    '> dev',
    '   ',
    '  VITE ready in 300 ms  ',
    '',
  ]
  assert.deepEqual(visibleOutputLines({ rows, limit: 12 }).lines, [
    '❯ npm run dev; exit',
    '> dev',
    '  VITE ready in 300 ms',
  ])
  assert.deepEqual(visibleOutputLines({ rows, limit: 1 }).lines, [
    '  VITE ready in 300 ms',
  ])
})
