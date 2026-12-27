import assert from 'node:assert/strict'
import test from 'node:test'

import { projectTransitionHtml } from '../desktop/projectTransition/projectTransition'

test('mirrors the main workspace while the project loads', () => {
  const html = projectTransitionHtml({ projectName: 'mailboxi', platform: 'darwin' })
  // Title bar: draggable, with breadcrumbs and skeleton actions.
  assert.match(html, /mailboxi/)
  assert.match(html, /Main/)
  assert.doesNotMatch(html, /New feature/)
  // Agents sidebar skeleton.
  // Workspace panel tabs are skeletons, with the first (Browser) in front.
  assert.doesNotMatch(html, /Project Settings|NPM Scripts|Source Code/)
  assert.match(html, /aria-busy="true"/)
  // The old project home is gone.
  assert.doesNotMatch(html, /Workspaces/)
})

test('leaves out the title bar where the app has none', () => {
  const html = projectTransitionHtml({ projectName: 'mailboxi', platform: 'linux' })
  assert.doesNotMatch(html, /mailboxi/)
  assert.match(html, /aria-busy="true"/)
})

test('escapes a project name shown in the breadcrumbs', () => {
  const html = projectTransitionHtml({
    projectName: 'avatar & <co>',
    platform: 'darwin',
  })
  assert.match(html, /avatar &amp; &lt;co&gt;/)
  assert.doesNotMatch(html, /avatar & <co>/)
})
