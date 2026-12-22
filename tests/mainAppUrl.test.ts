import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  applyPreviewPort,
  resolveMainAppUrl,
} from '../src/utils/navigation/mainAppUrl/mainAppUrl'

test('the main preview uses the selected project framework and explicit address', () => {
  assert.equal(
    resolveMainAppUrl({ dependencies: { next: '16' } }).url,
    'http://127.0.0.1:3000',
  )
  assert.equal(
    resolveMainAppUrl({ dependencies: { expo: '1', vite: '1' } }).url,
    'http://127.0.0.1:8081',
  )
  assert.equal(
    resolveMainAppUrl({ dependencies: { vite: '1' } }).url,
    'http://127.0.0.1:5173',
  )
  assert.equal(
    resolveMainAppUrl({
      configured: ' http://localhost:4321/ ',
      dependencies: { next: '16' },
    }).url,
    'http://localhost:4321',
  )
})

test('applyPreviewPort keeps the host and changes only the port', () => {
  assert.equal(
    applyPreviewPort({ url: 'http://127.0.0.1:3000', port: 3010 }),
    'http://127.0.0.1:3010',
  )
  assert.equal(
    applyPreviewPort({ url: 'http://127.0.0.1:3000', port: null }),
    'http://127.0.0.1:3000',
  )
})
