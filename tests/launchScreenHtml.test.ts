import assert from 'node:assert/strict'
import test from 'node:test'

import { launchScreenHtml } from '../desktop/launchScreenHtml/launchScreenHtml'

test('shows the orb, the name, and an initializing bar', () => {
  const html = launchScreenHtml({
    motionSource: 'window.Motion = {}',
    logoDataUrl: 'data:image/png;base64,aaaa',
  }).html
  assert.match(html, /src="data:image\/png;base64,aaaa"/)
  assert.match(html, /<h1>Agent Center<\/h1>/)
  assert.match(html, /Initializing\.\.\./)
  assert.match(html, /role="progressbar"/)
  assert.match(html, /window\.Motion/)
})

test('a cover splash seeks the bar forward from the first splash', () => {
  const html = launchScreenHtml({
    motionSource: 'window.Motion = {}',
    logoDataUrl: 'data:image/png;base64,aaaa',
    progressStartedAt: 1_700_000_000_000,
  }).html
  assert.match(html, /Date\.now\(\) - 1700000000000 \+ 50/)
})
