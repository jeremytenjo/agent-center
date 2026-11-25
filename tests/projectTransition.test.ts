import assert from 'node:assert/strict'
import test from 'node:test'

import { projectTransitionHtml } from '../desktop/projectTransition/projectTransition'

test('matches the project page header and agent sidebar while the page loads', () => {
  const html = projectTransitionHtml({
    projectName: 'mailboxi',
    platform: 'darwin',
    logoDataUrl: 'data:image/png;base64,AAAA',
  })
  assert.match(html, /<span class="crumb">Home<\/span>/)
  assert.match(
    html,
    /<span class="crumb crumb-project" aria-current="page">mailboxi<\/span>/,
  )
  assert.match(html, /src="data:image\/png;base64,AAAA"/)
  assert.match(html, /New feature/)
  assert.match(html, /<h1>Workspaces<\/h1>/)
  assert.match(html, /<th>Workspace<\/th>/)
  assert.match(html, /class="app"/)
  assert.match(html, /class="sidebar"/)
  assert.match(html, /class="search-skeleton"/)
  assert.equal(html.match(/class="conversation"/g)?.length, 3)
  assert.equal(html.match(/<tr><td><div class="skeleton"/g)?.length, 5)
  assert.match(html, /aria-busy="true"/)
  assert.match(html, /titlebar/)
  assert.doesNotMatch(html, /Agent Center/)
})

test('falls back to a logo placeholder when the logo is unavailable', () => {
  const html = projectTransitionHtml({ projectName: 'mailboxi', platform: 'linux' })
  assert.match(html, /class="logo logo-placeholder"/)
  assert.doesNotMatch(html, /<img class="logo"/)
  assert.doesNotMatch(html, /class="titlebar"/)
})

test('escapes a project name shown in the breadcrumbs', () => {
  const html = projectTransitionHtml({
    projectName: 'avatar & <co>',
    platform: 'linux',
  })
  assert.match(html, /avatar &amp; &lt;co&gt;/)
  assert.doesNotMatch(html, /avatar & <co>/)
})
