import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'

import { BinaryView } from '../src/modules/sourceControl/ui/SourceControl/BinaryView'

const mediaUrl = (side: 'working' | 'head'): string =>
  `/api/source-control/media?path=art%2Fphoto.png&side=${side}`

test('renders both versions of a changed image with a comparison toggle', () => {
  const html = renderToStaticMarkup(
    createElement(BinaryView, {
      path: 'art/photo.png',
      media: { kind: 'image', contentType: 'image/png' },
      workingAvailable: true,
      headAvailable: true,
      mediaUrl,
    }),
  )
  assert.match(html, /Compare/)
  assert.match(html, /Before/)
  assert.match(html, /After/)
  assert.match(
    html,
    /src="\/api\/source-control\/media\?path=art%2Fphoto.png&amp;side=head"/,
  )
  assert.match(
    html,
    /src="\/api\/source-control\/media\?path=art%2Fphoto.png&amp;side=working"/,
  )
})

test('renders a new image without a comparison toggle', () => {
  const html = renderToStaticMarkup(
    createElement(BinaryView, {
      path: 'art/photo.png',
      media: { kind: 'image', contentType: 'image/png' },
      workingAvailable: true,
      headAvailable: false,
      mediaUrl,
    }),
  )
  assert.match(html, /After \(new file\)/)
  assert.match(html, /side=working/)
  assert.doesNotMatch(html, /side=head/)
  assert.doesNotMatch(html, /Compare/)
})

test('explains binary formats that have no preview', () => {
  const html = renderToStaticMarkup(
    createElement(BinaryView, {
      path: 'art/model.glb',
      media: null,
      workingAvailable: true,
      headAvailable: false,
      mediaUrl,
    }),
  )
  assert.match(html, /No preview for this binary file/)
  assert.match(html, /Added since the last commit/)
  assert.doesNotMatch(html, /<img/)
})
