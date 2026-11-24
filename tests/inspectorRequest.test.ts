import assert from 'node:assert/strict'
import test from 'node:test'

import { readInspectorRequest } from '../desktop/inspectorRequest/inspectorRequest'

test('reads the Code Inspector request for a file location', () => {
  assert.deepEqual(
    readInspectorRequest({
      url: 'http://127.0.0.1:5678/?file=%2Fwork%2Fmailboxi%2Fapp%2Fpage.tsx&line=17&column=9',
    }),
    {
      request: {
        file: '/work/mailboxi/app/page.tsx',
        line: 17,
        column: 9,
      },
    },
  )
})

test('omits missing or invalid positions', () => {
  assert.deepEqual(
    readInspectorRequest({ url: 'http://127.0.0.1:5678/?file=%2Fwork%2Fpage.tsx' }),
    { request: { file: '/work/page.tsx' } },
  )
  assert.deepEqual(
    readInspectorRequest({
      url: 'http://127.0.0.1:5678/?file=%2Fwork%2Fpage.tsx&line=0&column=abc',
    }),
    { request: { file: '/work/page.tsx' } },
  )
})

test('ignores requests without a file or outside HTTP', () => {
  assert.deepEqual(readInspectorRequest({ url: 'http://127.0.0.1:5678/' }), {
    request: null,
  })
  assert.deepEqual(
    readInspectorRequest({
      url: 'https://example.com/?file=%2Fwork%2Fpage.tsx&line=1',
    }),
    { request: null },
  )
  assert.deepEqual(readInspectorRequest({ url: 'not a url' }), { request: null })
})
