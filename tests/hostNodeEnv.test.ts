import assert from 'node:assert/strict'
import test from 'node:test'

import {
  HOST_NODE_ENV_KEY,
  hostNodeEnvMarker,
  restoreHostNodeEnv,
} from '../src/core/runtime/hostNodeEnv/hostNodeEnv'

test('the host records its NODE_ENV, empty when it has none', () => {
  assert.deepEqual(hostNodeEnvMarker({ env: {} }).marker, { [HOST_NODE_ENV_KEY]: '' })
  assert.deepEqual(hostNodeEnvMarker({ env: { NODE_ENV: 'development' } }).marker, {
    [HOST_NODE_ENV_KEY]: 'development',
  })
})

test('the server drops the NODE_ENV Vite set when the host had none', () => {
  const env: NodeJS.ProcessEnv = { NODE_ENV: 'production', [HOST_NODE_ENV_KEY]: '' }
  assert.equal(restoreHostNodeEnv({ env }).restored, true)
  assert.equal('NODE_ENV' in env, false)
})

test("the server puts back the host's own NODE_ENV", () => {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    [HOST_NODE_ENV_KEY]: 'development',
  }
  restoreHostNodeEnv({ env })
  assert.equal(env.NODE_ENV, 'development')
})

test('a server the host did not start keeps its NODE_ENV', () => {
  const env: NodeJS.ProcessEnv = { NODE_ENV: 'development' }
  assert.equal(restoreHostNodeEnv({ env }).restored, false)
  assert.equal(env.NODE_ENV, 'development')
})
