import assert from 'node:assert/strict'
import test from 'node:test'

import { previewUserAgent } from '../desktop/previewUserAgent/previewUserAgent'

test('reports a plain Chrome user agent for every platform', () => {
  const mac = previewUserAgent({ platform: 'darwin', chrome: '140.0.0.0' })
  assert.match(mac, /Macintosh; Intel Mac OS X/)
  assert.match(mac, /Chrome\/140\.0\.0\.0 Safari\/537\.36/)
  assert.doesNotMatch(mac, /Electron|Agent Center/)
  assert.match(
    previewUserAgent({ platform: 'win32', chrome: '140.0.0.0' }),
    /Windows NT 10\.0; Win64; x64/,
  )
  assert.match(
    previewUserAgent({ platform: 'linux', chrome: '140.0.0.0' }),
    /X11; Linux x86_64/,
  )
})
