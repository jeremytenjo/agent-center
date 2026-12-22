import assert from 'node:assert/strict'
import test from 'node:test'

import {
  cleanGeneratedTitle,
  conversationTitlePrompt,
  deriveConversationTitle,
} from '../src/modules/conversations/core/conversationTitle/conversationTitle'

test('uses the first meaningful line of the message', () => {
  assert.equal(
    deriveConversationTitle({ message: '\n\nFix the login redirect\nand the tests' }),
    'Fix the login redirect',
  )
})

test('strips markdown markers that would read like noise', () => {
  assert.equal(
    deriveConversationTitle({ message: '## Investigate the crash' }),
    'Investigate the crash',
  )
  assert.equal(
    deriveConversationTitle({ message: '- Make the sidebar resizable' }),
    'Make the sidebar resizable',
  )
  assert.equal(deriveConversationTitle({ message: '```ts\nconst x = 1' }), 'const x = 1')
})

test('collapses whitespace and trims', () => {
  assert.equal(
    deriveConversationTitle({ message: '   Too    many   spaces   ' }),
    'Too many spaces',
  )
})

test('cuts a long title on a word boundary with an ellipsis', () => {
  const title = deriveConversationTitle({
    message: 'a'.repeat(10) + ' ' + 'b'.repeat(10) + ' ' + 'c'.repeat(60),
  })
  assert.ok(title)
  assert.ok(title.endsWith('…'))
  assert.ok(title.length <= 61)
  assert.ok(!title.slice(0, -1).endsWith(' '))
})

test('hard-cuts a single long token', () => {
  const title = deriveConversationTitle({ message: 'x'.repeat(120) })
  assert.equal(title, `${'x'.repeat(60)}…`)
})

test('falls back to the first attachment name when the message is empty', () => {
  assert.equal(
    deriveConversationTitle({
      message: '   ',
      attachments: [{ name: 'screenshot.png' }],
    }),
    'screenshot.png',
  )
})

test('returns undefined when there is nothing to title the conversation with', () => {
  assert.equal(deriveConversationTitle({ message: '   \n ' }), undefined)
})

test('asks the model to summarize the request in a few words', () => {
  const prompt = conversationTitlePrompt({
    message: 'Use black and white logos of the actual companies',
    attachments: [{ name: 'indicator.png' }],
  })
  assert.match(prompt, /2 to 5 words/)
  assert.match(prompt, /instead of copying its opening words/)
  assert.match(prompt, /Use black and white logos of the actual companies/)
  assert.match(prompt, /Attached files: indicator\.png/)
})

test('cleans a generated title down to a few plain words', () => {
  assert.equal(
    cleanGeneratedTitle({ text: 'Monochrome company logos' }),
    'Monochrome company logos',
  )
  assert.equal(
    cleanGeneratedTitle({ text: '"Monochrome company logos."\n' }),
    'Monochrome company logos',
  )
  assert.equal(
    cleanGeneratedTitle({ text: 'Title: **fix login redirect**' }),
    'Fix login redirect',
  )
  assert.equal(
    cleanGeneratedTitle({
      text: 'Replace provider logos with monochrome official company marks now',
    }),
    'Replace provider logos with monochrome official',
  )
  assert.equal(cleanGeneratedTitle({ text: '```\n\n' }), undefined)
})
