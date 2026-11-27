import assert from 'node:assert/strict'
import test from 'node:test'

import { launchScreenHtml } from '../desktop/launchScreenHtml/launchScreenHtml'

test('shows the orb, the name, and an initializing bar', () => {
  const html = launchScreenHtml({ logoDataUrl: 'data:image/png;base64,aaaa' }).html
  assert.match(html, /src="data:image\/png;base64,aaaa"/)
  assert.match(html, /<h1>Agent Center<\/h1>/)
  assert.match(html, /Initializing\.\.\./)
  assert.match(html, /role="progressbar"/)
  assert.match(html, /-webkit-app-region:\s*drag/)
  assert.match(html, /prefers-reduced-motion/)
  assert.match(html, /is-exiting/)
  assert.match(html, /enter-orb 900ms/)
  assert.match(html, /window\.launchExit/)
})
