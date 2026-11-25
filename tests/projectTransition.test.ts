import assert from 'node:assert/strict'
import test from 'node:test'

import { projectTransitionHtml } from '../desktop/projectTransition/projectTransition'

test('mirrors the main workspace while the project loads', () => {
  const html = projectTransitionHtml({ projectName: 'mailboxi', platform: 'darwin' })
  // Title bar: the same breadcrumbs and actions the real title bar shows.
  assert.match(html, /class="titlebar"/)
  assert.match(html, /<span class="current">mailboxi<\/span>/)
  assert.match(html, /<span class="current">Main<\/span>/)
  assert.match(html, /New feature/)
  // Agents sidebar skeleton.
  assert.match(html, /class="sidebar"/)
  assert.match(html, /class="search-skeleton"/)
  assert.equal(html.match(/class="conversation"/g)?.length, 3)
  // Workspace panels, with Browser in front.
  const tabs = [
    ...html.matchAll(/<span class="panel-tab( active)?">.*?<\/svg>([^<]+)<\/span>/g),
  ]
  assert.deepEqual(
    tabs.map((tab) => tab[2]),
    ['Browser', 'Terminal', 'Files', 'Source Code', 'NPM Scripts', 'Project Settings'],
  )
  assert.equal(tabs[0]?.[1], ' active')
  assert.match(html, /class="address"/)
  assert.match(html, /aria-busy="true"/)
  // The old project home is gone.
  assert.doesNotMatch(html, /Workspaces/)
  assert.doesNotMatch(html, /<span class="crumb">Home<\/span>/)
})

test('leaves out the title bar where the app has none', () => {
  const html = projectTransitionHtml({ projectName: 'mailboxi', platform: 'linux' })
  assert.doesNotMatch(html, /class="titlebar"/)
  assert.match(html, /class="panel-tabs"/)
})

test('escapes a project name shown in the breadcrumbs', () => {
  const html = projectTransitionHtml({
    projectName: 'avatar & <co>',
    platform: 'darwin',
  })
  assert.match(html, /avatar &amp; &lt;co&gt;/)
  assert.doesNotMatch(html, /avatar & <co>/)
})
