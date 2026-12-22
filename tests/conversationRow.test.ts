import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'

import { ConversationRow } from '../src/modules/conversations/ui/ConversationRow/ConversationRow'

const base = {
  title: 'Release notes agent',
  status: 'idle' as const,
  onOpen: () => undefined,
  onTogglePin: () => undefined,
  onToggleSettled: () => undefined,
}

test('one row renders the title, timestamp, detail, meta, and every supported action', () => {
  const html = renderToStaticMarkup(
    createElement(ConversationRow, {
      ...base,
      timestamp: '2m ago',
      detail: 'Release notes · deepseek-flash · low effort',
      meta: createElement('span', null, 'Settled'),
      openLabel: 'Release notes agent, Ready',
      onDiscardDraft: () => undefined,
      onDelete: () => undefined,
    }),
  )
  assert.match(html, /Release notes agent/)
  assert.match(html, /2m ago/)
  assert.match(html, /Release notes · deepseek-flash · low effort/)
  assert.match(html, /Settled/)
  assert.match(html, /aria-label="Release notes agent, Ready"/)
  for (const label of [
    'Pin conversation',
    'Settle conversation',
    'Delete conversation',
  ]) {
    assert.match(html, new RegExp(`aria-label="${label}"`))
  }
  // Rename and the read/unread toggle live elsewhere in the UI.
  assert.doesNotMatch(html, /aria-label="Rename conversation"/)
  assert.doesNotMatch(html, /aria-label="Mark unread"/)
})

test('a pinned unread row shows unread and offers unpin, with no pin marker', () => {
  const html = renderToStaticMarkup(
    createElement(ConversationRow, { ...base, pinned: true, unread: true }),
  )
  // Pinned rows sit under a Pinned heading, so the row has no marker of its own.
  assert.doesNotMatch(html, /aria-label="Pinned"/)
  assert.match(html, /title="Unread"/)
  assert.match(html, /aria-label="Unpin conversation"/)
})

test('a settled row offers only un-settle', () => {
  const html = renderToStaticMarkup(
    createElement(ConversationRow, { ...base, settled: true }),
  )
  assert.match(html, /opacity-60/)
  assert.match(html, /aria-label="Un-settle conversation"/)
  assert.doesNotMatch(html, /aria-label="Pin conversation"/)
  assert.doesNotMatch(html, /aria-label="Rename conversation"/)
})

test('a draft previews until a message match replaces it', () => {
  const draft = renderToStaticMarkup(
    createElement(ConversationRow, {
      ...base,
      draft: 'Half-written   message',
      onDiscardDraft: () => undefined,
    }),
  )
  assert.match(draft, /Draft: Half-written message/)
  assert.match(draft, /aria-label="Discard draft"/)

  const matched = renderToStaticMarkup(
    createElement(ConversationRow, {
      ...base,
      draft: 'Half-written   message',
      messageMatch: 'the reply mentioned this',
      onDiscardDraft: () => undefined,
    }),
  )
  assert.match(matched, /“the reply mentioned this”/)
  assert.doesNotMatch(matched, /Draft:/)
})

test('an error only appears when provided and no actions are added', () => {
  const failed = renderToStaticMarkup(
    createElement(ConversationRow, {
      ...base,
      status: 'failed',
      error: 'The runtime exited.',
    }),
  )
  assert.match(failed, /The runtime exited\./)
  assert.match(failed, /text-destructive/)

  const readOnly = renderToStaticMarkup(
    createElement(ConversationRow, {
      title: 'Read only',
      status: 'idle',
      onOpen: () => undefined,
    }),
  )
  assert.doesNotMatch(readOnly, /aria-label="Rename conversation"/)
  assert.doesNotMatch(readOnly, /aria-label="Settle conversation"/)
})

test('unread lights the status dot instead of adding a second dot', () => {
  const html = renderToStaticMarkup(
    createElement(ConversationRow, { ...base, unread: true, timestamp: '2m ago' }),
  )
  assert.equal(html.match(/rounded-full/g)?.length, 1)
  assert.match(html, /bg-primary/)
  assert.doesNotMatch(html, /bg-muted-foreground\/40/)
  assert.match(html, /<span class="sr-only">Unread<\/span>/)
})

test('a working unread row keeps its running border, not the unread dot', () => {
  const html = renderToStaticMarkup(
    createElement(ConversationRow, { ...base, unread: true, status: 'working' }),
  )
  assert.match(html, /spin_3s/)
  assert.doesNotMatch(html, /title="Unread"/)
  assert.doesNotMatch(html, /bg-primary/)
})

test('a running row draws an animated border instead of a pulsing status dot', () => {
  const html = renderToStaticMarkup(
    createElement(ConversationRow, { ...base, status: 'working' }),
  )
  assert.match(html, /animate-\[spin_3s_linear_infinite\]/)
  assert.match(html, /motion-reduce:hidden/)
  assert.match(html, /<span class="sr-only">Running<\/span>/)
  assert.doesNotMatch(html, /animate-pulse/)
  assert.match(html, /var\(--color-foreground\)_100%/)
  const idle = renderToStaticMarkup(createElement(ConversationRow, base))
  assert.doesNotMatch(idle, /spin_3s/)
})

test('an idle, read row shows no dot', () => {
  const html = renderToStaticMarkup(createElement(ConversationRow, base))
  assert.doesNotMatch(html, /rounded-full/)
})

test('a row waiting to send shows a yellow dot, even when unread', () => {
  const html = renderToStaticMarkup(
    createElement(ConversationRow, { ...base, waiting: true, unread: true }),
  )
  assert.equal(html.match(/rounded-full/g)?.length, 1)
  assert.match(html, /bg-warning/)
  assert.doesNotMatch(html, /bg-primary/)
  assert.match(html, /title="Waiting to send"/)
  assert.match(html, /<span class="sr-only">Waiting to send<\/span>/)
})
