import assert from 'node:assert/strict'
import test from 'node:test'

import { buildWebSearchUrl } from '../src/app/shells/CommandBar/utils/buildWebSearchUrl/buildWebSearchUrl'

test('builds a Google search URL from a trimmed query', () => {
  assert.deepEqual(buildWebSearchUrl({ query: '  t3code  ' }), {
    url: 'https://www.google.com/search?q=t3code',
  })
  assert.deepEqual(buildWebSearchUrl({ query: 'react & cmdk?' }), {
    url: 'https://www.google.com/search?q=react+%26+cmdk%3F',
  })
})

test('returns null for empty or whitespace-only queries', () => {
  assert.deepEqual(buildWebSearchUrl({ query: '' }), { url: null })
  assert.deepEqual(buildWebSearchUrl({ query: '   \t\n  ' }), { url: null })
})
