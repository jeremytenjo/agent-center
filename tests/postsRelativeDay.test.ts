import assert from 'node:assert/strict'
import test from 'node:test'

import { relativeDay } from '../src/modules/content/ui/ContentStudio/PostsHome/utils/relativeDay/relativeDay'

const now = new Date(2026, 11, 30, 23, 30)

test('relativeDay labels today and tomorrow by local calendar day', () => {
  assert.equal(relativeDay({ at: new Date(2026, 11, 30, 9, 0), now }), 'Today')
  assert.equal(relativeDay({ at: new Date(2026, 11, 31, 0, 5), now }), 'Tomorrow')
})

test('relativeDay counts the days left after tomorrow', () => {
  assert.equal(relativeDay({ at: new Date(2027, 0, 1, 9, 0), now }), 'In 2 days')
  assert.equal(relativeDay({ at: new Date(2027, 0, 6, 9, 0), now }), 'In 7 days')
})

test('relativeDay leaves past days unlabeled', () => {
  assert.equal(relativeDay({ at: new Date(2026, 11, 29, 9, 0), now }), undefined)
})
