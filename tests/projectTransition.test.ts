import assert from 'node:assert/strict'
import test from 'node:test'

import { projectTransitionHtml } from '../desktop/projectTransition/projectTransition'

test('shows known project chrome while only the workspace rows load', () => {
  const html = projectTransitionHtml({ projectName: 'mailboxi', platform: 'darwin' })
  assert.match(html, /Agent Center/)
  assert.match(html, /mailboxi/)
  assert.match(html, /<h1>Workspaces<\/h1>/)
  assert.match(html, /<th>Workspace<\/th>/)
  assert.equal(html.match(/<tr><td><div class="skeleton"/g)?.length, 5)
  assert.match(html, /aria-busy="true"/)
  assert.match(html, /titlebar/)
})

test('escapes a project name shown in the breadcrumbs', () => {
  const html = projectTransitionHtml({
    projectName: 'avatar & <co>',
    platform: 'linux',
  })
  assert.match(html, /avatar &amp; &lt;co&gt;/)
  assert.doesNotMatch(html, /avatar & <co>/)
  assert.doesNotMatch(html, /class="titlebar"/)
})
