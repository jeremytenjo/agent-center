import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'

import { BranchLabel } from '../src/modules/sourceControl/ui/SourceControl/BranchLabel'

test('renders the checked-out branch as static text', () => {
  const html = renderToStaticMarkup(
    createElement(BranchLabel, {
      branch: 'main',
      upstream: 'origin/main',
      ahead: 2,
      behind: 1,
    }),
  )
  assert.match(html, />main</)
  assert.match(html, /origin\/main/)
  assert.match(html, /title="main → origin\/main"/)
  assert.doesNotMatch(html, /<button/)
  assert.doesNotMatch(html, /aria-haspopup/)
  assert.doesNotMatch(html, /ChevronDown/)
})

test('shows HEAD when no branch name is available', () => {
  const html = renderToStaticMarkup(
    createElement(BranchLabel, {
      branch: '',
      upstream: null,
      ahead: 0,
      behind: 0,
    }),
  )
  assert.match(html, />HEAD</)
  assert.match(html, /title="HEAD"/)
  assert.doesNotMatch(html, /→/)
})
