import assert from 'node:assert/strict'
import test from 'node:test'

import { describeLoadError } from '../src/utils/api/describeLoadError/describeLoadError'

test('browser network failures become a cause and a next step', () => {
  for (const message of [
    'Load failed',
    'Failed to fetch',
    'NetworkError when attempting to fetch resource.',
  ]) {
    const description = describeLoadError({ message, online: true })
    assert.equal(description.kind, 'unreachable')
    assert.equal(description.title, 'Can’t reach Agent Center')
    assert.equal(description.details, message)
  }
})

test('on a phone, an unreachable Mac points at Tailscale', () => {
  const description = describeLoadError({
    message: 'Load failed',
    online: true,
    phone: true,
  })
  assert.equal(description.kind, 'unreachable')
  assert.equal(description.title, 'Can’t reach your Mac')
  assert.match(description.body, /Tailscale is connected on this phone/)
  assert.equal(description.details, 'Load failed')
})

test('an offline device says so before anything else', () => {
  const description = describeLoadError({ message: 'Load failed', online: false })
  assert.equal(description.kind, 'offline')
  assert.equal(description.title, 'You are offline')
})

test('timeouts and server errors keep the raw text as details', () => {
  assert.equal(describeLoadError({ message: 'Request timed out' }).kind, 'timeout')
  const server = describeLoadError({ message: '502 Bad Gateway' })
  assert.equal(server.kind, 'server')
  assert.equal(server.details, '502 Bad Gateway')
})

test('a readable server message is shown as the body', () => {
  const description = describeLoadError({ message: 'Feature F-12 does not exist.' })
  assert.equal(description.kind, 'other')
  assert.equal(description.body, 'Feature F-12 does not exist.')
  assert.equal(description.details, undefined)
})
