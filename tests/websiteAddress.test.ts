import assert from 'node:assert/strict'
import test from 'node:test'
import { websiteAddress } from '../src/pages/WorkspacePage/utils/websiteAddress'

test('website addresses accept domains and preserve explicit web protocols', () => {
  assert.equal(websiteAddress({ value: ' as.com/path ' }).url.href, 'https://as.com/path')
  assert.equal(
    websiteAddress({ value: 'http://localhost:3000' }).url.href,
    'http://localhost:3000/',
  )
  assert.equal(
    websiteAddress({ value: 'localhost:3000' }).url.href,
    'https://localhost:3000/',
  )
  assert.throws(() => websiteAddress({ value: 'javascript:alert(1)' }))
  assert.throws(() => websiteAddress({ value: '' }))
})
