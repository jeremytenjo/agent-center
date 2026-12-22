import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'

import { QueuedAttachments } from '../src/modules/conversations/ui/QueuedAttachments/QueuedAttachments'

const file = (name: string, type: string) => new File(['x'], name, { type })

test('a queued message without attachments shows no thumbnail', () => {
  assert.equal(renderToStaticMarkup(createElement(QueuedAttachments, { files: [] })), '')
})

test('a queued attachment is a button that opens it, with no paperclip tile', () => {
  const html = renderToStaticMarkup(
    createElement(QueuedAttachments, { files: [file('shot.png', 'image/png')] }),
  )
  assert.match(html, /<button[^>]*aria-label="Open attachment shot.png"/)
  assert.match(html, /aria-haspopup="dialog"/)
  assert.doesNotMatch(html, /paperclip/i)
})

test('several queued attachments show how many there are', () => {
  const html = renderToStaticMarkup(
    createElement(QueuedAttachments, {
      files: [file('a.png', 'image/png'), file('notes.md', 'text/markdown')],
    }),
  )
  assert.match(html, /aria-label="Open 2 attachments"/)
  assert.match(html, />2<\/span>/)
})
