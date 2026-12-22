import assert from 'node:assert/strict'
import test from 'node:test'

import {
  pushCommandBarRecent,
  readCommandBarRecents,
  recordCommandBarRecent,
} from '../src/utils/navigation/commandBarRecents/commandBarRecents'
import { setProjectStorageScope } from '../src/utils/project/projectStorage/projectStorage'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

test('pushes the latest command first, deduped and bounded', () => {
  assert.deepEqual(pushCommandBarRecent({ recents: ['a', 'b', 'c'], commandId: 'b' }), [
    'b',
    'a',
    'c',
  ])
  assert.deepEqual(
    pushCommandBarRecent({ recents: ['a', 'b', 'c'], commandId: 'd', limit: 3 }),
    ['d', 'a', 'b'],
  )
})

test('keeps a separate recents list per project', () => {
  const storage = memoryStorage()
  try {
    setProjectStorageScope({ scope: '/repo/one' })
    recordCommandBarRecent({ commandId: 'refresh', storage })
    recordCommandBarRecent({ commandId: 'focus-tab-files', storage })

    setProjectStorageScope({ scope: '/repo/two' })
    assert.deepEqual(readCommandBarRecents({ storage }), [])
    recordCommandBarRecent({ commandId: 'new-feature', storage })

    setProjectStorageScope({ scope: '/repo/one' })
    assert.deepEqual(readCommandBarRecents({ storage }), ['focus-tab-files', 'refresh'])
    setProjectStorageScope({ scope: '/repo/two' })
    assert.deepEqual(readCommandBarRecents({ storage }), ['new-feature'])
  } finally {
    setProjectStorageScope({ scope: '' })
  }
})

test('ignores malformed stored recents', () => {
  const storage = memoryStorage()
  storage.setItem('agent-center.command-bar-recents', '{"bad":true}')
  assert.deepEqual(readCommandBarRecents({ storage }), [])
  storage.setItem('agent-center.command-bar-recents', '["a", 1, "a", "b"]')
  assert.deepEqual(readCommandBarRecents({ storage }), ['a', 'b'])
})
