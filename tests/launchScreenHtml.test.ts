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
  assert.match(html, /-webkit-app-region:\s*drag/)
  assert.match(html, /prefers-reduced-motion/)
  assert.match(html, /is-exiting/)
  assert.match(html, /scale: \[1, 0.94, 1.45, 2.7, 4.2\]/)
  assert.match(html, /window\.launchExit/)
  assert.match(html, /window\.Motion/)
  assert.doesNotMatch(html, /progress\.time =/)
})

test('a cover splash seeks the bar forward from the first splash', () => {
  const html = launchScreenHtml({
    motionSource: 'window.Motion = {}',
    logoDataUrl: 'data:image/png;base64,aaaa',
    progressStartedAt: 1_700_000_000_000,
  }).html
  assert.match(html, /Date\.now\(\) - 1700000000000 \+ 50/)
  assert.match(html, /progress\.time = Math.min/)
  assert.match(html, /fill\.style\.width = held/)
  assert.match(html, /width: \[held, '100%'\]/)
})
