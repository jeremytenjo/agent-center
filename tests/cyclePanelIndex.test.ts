import assert from 'node:assert/strict'
import test from 'node:test'

import { cyclePanelIndex } from '../src/utils/navigation/cyclePanelIndex/cyclePanelIndex'

test('cycles tabs in a loop in both directions', () => {
  assert.deepEqual(cyclePanelIndex({ index: 0, count: 3, direction: 'next' }), {
    index: 1,
  })
  assert.deepEqual(cyclePanelIndex({ index: 2, count: 3, direction: 'next' }), {
    index: 0,
  })
  assert.deepEqual(cyclePanelIndex({ index: 0, count: 3, direction: 'previous' }), {
    index: 2,
  })
  assert.deepEqual(cyclePanelIndex({ index: 1, count: 3, direction: 'previous' }), {
    index: 0,
  })
})

test('handles empty and single-tab groups', () => {
  assert.deepEqual(cyclePanelIndex({ index: 0, count: 1, direction: 'next' }), {
    index: 0,
  })
  assert.deepEqual(cyclePanelIndex({ index: 0, count: 0, direction: 'next' }), {
    index: -1,
  })
})
