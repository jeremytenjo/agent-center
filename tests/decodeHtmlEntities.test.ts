import assert from 'node:assert/strict'
import test from 'node:test'

import { decodeHtmlEntities } from '../src/modules/email/core/decodeHtmlEntities/decodeHtmlEntities'

test('email snippets show the characters Gmail escaped', () => {
  assert.equal(
    decodeHtmlEntities('You&#39;re swamped &amp; haven&#x27;t &quot;replied&quot;'),
    `You're swamped & haven't "replied"`,
  )
  assert.equal(decodeHtmlEntities('a&nbsp;b &lt;c&gt; &apos;d&apos;'), "a b <c> 'd'")
})

test('unknown or invalid references stay as written', () => {
  assert.equal(
    decodeHtmlEntities('&bogus; &#0; &#x110000; AT&T'),
    '&bogus; &#0; &#x110000; AT&T',
  )
  assert.equal(decodeHtmlEntities('&amp;#39;'), '&#39;')
})
