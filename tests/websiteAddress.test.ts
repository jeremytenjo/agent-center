import assert from 'node:assert/strict'
import test from 'node:test'
import {
  browserAddress,
  websiteAddress,
} from '../src/pages/WorkspacePage/utils/websiteAddress'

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

test('browser address resolves URLs and searches without accepting unsafe schemes', () => {
  assert.equal(browserAddress({ value: 'as.com/path' }).url.href, 'https://as.com/path')
  assert.equal(
    browserAddress({ value: 'localhost:3000' }).url.href,
    'https://localhost:3000/',
  )
  assert.equal(browserAddress({ value: 'as' }).url.searchParams.get('q'), 'as')
  assert.equal(
    browserAddress({ value: 'news today' }).url.searchParams.get('q'),
    'news today',
  )
  assert.throws(() => browserAddress({ value: 'javascript:alert(1)' }))
  assert.throws(() => browserAddress({ value: '' }))
})
