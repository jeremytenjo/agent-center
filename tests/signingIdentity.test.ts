import assert from 'node:assert/strict'
import test from 'node:test'

import {
  parseSigningIdentity,
  resolveSigningIdentity,
} from '../desktop/appBundle/signingIdentity/signingIdentity'

const sha = 'A'.repeat(40)

test('parseSigningIdentity picks the first Apple Development identity', () => {
  const output = [
    `  1) ${'B'.repeat(40)} "Developer ID Installer: Someone (X1)"`,
    `  2) ${sha} "Apple Development: dev@example.com (KQ1)"`,
    '     2 valid identities found',
  ].join('\n')
  assert.deepEqual(parseSigningIdentity(output), {
    identity: sha,
    name: 'Apple Development: dev@example.com (KQ1)',
  })
  assert.equal(parseSigningIdentity('     0 valid identities found'), null)
})

test('resolveSigningIdentity honors the override and never signs tests with a certificate', () => {
  assert.equal(
    resolveSigningIdentity({ AGENT_CENTER_CODESIGN_IDENTITY: '-' }).identity,
    '-',
  )
  assert.equal(
    resolveSigningIdentity({ AGENT_CENTER_CODESIGN_IDENTITY: sha }).identity,
    sha,
  )
  assert.deepEqual(resolveSigningIdentity({ AGENT_CENTER_TEST: '1' }), {
    identity: '-',
    name: null,
  })
})
