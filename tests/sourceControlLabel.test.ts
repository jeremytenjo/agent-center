import assert from 'node:assert/strict'
import test from 'node:test'

import { changedFilesLabel } from '../src/modules/sourceControl/lib/sourceControl/sourceControl'

test('labels the changed file count', () => {
  assert.equal(changedFilesLabel(undefined), null)
  assert.equal(changedFilesLabel(0), 'No changed files')
  assert.equal(changedFilesLabel(1), '1 changed file')
  assert.equal(changedFilesLabel(3), '3 changed files')
})
