import assert from 'node:assert/strict'
import test from 'node:test'

import { projectTransitionHtml } from '../desktop/projectTransition/projectTransition'

test('mirrors the main workspace while the project loads', () => {
  const html = projectTransitionHtml({ projectName: 'mailboxi', platform: 'darwin' })
  // Title bar: draggable, with breadcrumbs and skeleton actions.
  assert.match(html, /\.titlebar\s*\{[^}]*-webkit-app-region:\s*drag/)
  assert.match(html, /\.titlebar\s*\{[^}]*\bapp-region:\s*drag/)
  assert.match(html, /class="titlebar"/)
  assert.match(html, /<span class="current">mailboxi<\/span>/)
  assert.match(html, /<span class="current">Main<\/span>/)
  assert.doesNotMatch(html, /New feature/)
  assert.match(
    html,
    /<div class="titlebar-actions">[\s\S]*?<div class="bar" style="width: 96px"><\/div>[\s\S]*?<div class="bar" style="width: 112px"><\/div>/,
  )
  // Agents sidebar skeleton.
  assert.match(html, /class="sidebar"/)
  assert.match(html, /class="search-skeleton"/)
  assert.equal(html.match(/class="conversation"/g)?.length, 3)
  // Workspace panel tabs are skeletons, with the first (Browser) in front.
  const tabs = [
    ...html.matchAll(/<span class="panel-tab( active)?"><span class="tab-icon">/g),
  ]
  assert.equal(tabs.length, 6)
  assert.equal(tabs[0]?.[1], ' active')
  assert.equal(tabs.filter((tab) => tab[1]).length, 1)
  assert.doesNotMatch(html, /Project Settings|NPM Scripts|Source Code/)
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
