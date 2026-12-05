import assert from 'node:assert/strict'
import test from 'node:test'
import { MarkdownManager } from '@tiptap/markdown'

import { markdownExtensions } from '../src/components/MarkdownEditor/utils/markdownExtensions'

const manager = () =>
  new MarkdownManager({ extensions: markdownExtensions({}).extensions })

const roundTrip = (markdown: string): string => {
  const markdownManager = manager()
  return markdownManager.serialize(markdownManager.parse(markdown))
}

test('the Markdown editor keeps rich text, images, lists, tasks, code and tables', () => {
  const source = [
    '# Release notes',
    '',
    'Some **bold**, *italic*, ~~gone~~ and `code` with a [link](https://example.com).',
    '',
    '![Diagram](./media/diagram.png)',
    '',
    '- one',
    '- two',
    '',
    '1. first',
    '2. second',
    '',
    '- [ ] todo',
    '- [x] done',
    '',
    '> quoted',
    '',
    '```ts',
    'const a = 1',
    '```',
    '',
    '| a | b |',
    '| --- | --- |',
    '| 1 | 2 |',
  ].join('\n')
  const output = roundTrip(source)
  ;[
    '# Release notes',
    '**bold**',
    '~~gone~~',
    '`code`',
    '[link](https://example.com)',
    '![Diagram](./media/diagram.png)',
    '- one',
    '1. first',
    '- [ ] todo',
    '- [x] done',
    '> quoted',
    '```ts\nconst a = 1\n```',
    '| 1',
  ].forEach((fragment) =>
    assert.ok(output.includes(fragment), `missing ${fragment}\n${output}`),
  )
  // A second pass is stable, so opening and saving a file does not keep rewriting it.
  assert.equal(roundTrip(output), output)
})

test('image paths stay relative in Markdown even when the editor displays another URL', () => {
  const markdownManager = new MarkdownManager({
    extensions: markdownExtensions({
      resolveImageUrl: (src) => `/api/project/media?path=${encodeURIComponent(src)}`,
    }).extensions,
  })
  const output = markdownManager.serialize(markdownManager.parse('![Shot](./shot.png)'))
  assert.equal(output.trim(), '![Shot](./shot.png)')
})
