import assert from 'node:assert/strict'
import test from 'node:test'

import { markdownToPlainText } from '../src/modules/content/core/publishing/markdownToPlainText/markdownToPlainText'
import { splitPostForLength } from '../src/modules/content/core/publishing/splitPostForLength/splitPostForLength'
import {
  formatXText,
  xTextLength,
} from '../src/modules/content/core/publishing/publishingAdapters/x/x'
import { formatLinkedInText } from '../src/modules/content/core/publishing/publishingAdapters/linkedIn/linkedIn'
import { defaultPublishingRegistry } from '../src/modules/content/core/publishing/defaultPublishingRegistry/defaultPublishingRegistry'

test('Markdown becomes the plain text social platforms display', () => {
  const { text, removedImages } = markdownToPlainText({
    markdown: [
      '## Faster builds',
      '',
      'We made **builds** _twice_ as fast with `esbuild`. Read the [changelog](https://example.com/c).',
      '',
      '![Chart](./chart.png)',
      '',
      '- one',
      '- two',
      '  - nested',
      '',
      '1. first',
      '2. second',
      '',
      '- [x] shipped',
      '- [ ] next',
      '',
      '> quoted',
      '',
      'See https://example.com',
    ].join('\n'),
  })
  assert.equal(
    text,
    [
      'Faster builds',
      '',
      'We made builds twice as fast with esbuild. Read the changelog (https://example.com/c).',
      '',
      '• one',
      '• two',
      '  • nested',
      '',
      '1. first',
      '2. second',
      '',
      '☑ shipped',
      '☐ next',
      '',
      '> quoted',
      '',
      'See https://example.com',
    ].join('\n'),
  )
  assert.equal(removedImages, 1)
})

test('a long post splits at paragraphs, then sentences, within the limit', () => {
  const measure = (value: string) => value.length
  const { parts } = splitPostForLength({
    text: 'Short intro.\n\nFirst sentence here. Second sentence here. Third one.',
    maxLength: 30,
    measure,
  })
  assert.deepEqual(parts, [
    'Short intro.',
    'First sentence here.',
    'Second sentence here.',
    'Third one.',
  ])
  parts.forEach((part) => assert.ok(measure(part) <= 30))
  assert.deepEqual(splitPostForLength({ text: 'fits', maxLength: 30, measure }).parts, [
    'fits',
  ])
})

test('X gets plain text and an automatic thread for long posts', () => {
  const long = Array.from(
    { length: 12 },
    (_, index) => `Sentence number ${index + 1} is here.`,
  ).join(' ')
  const formatted = formatXText({ text: [`**Launch** day!\n\n${long}`] })
  assert.ok(formatted.text.length > 1)
  assert.equal(formatted.text[0]!.startsWith('Launch day!'), true)
  formatted.text.forEach((post) => assert.ok(xTextLength({ text: post }).length <= 280))
  assert.ok(formatted.warnings.some((warning) => warning.includes('was split')))
  assert.equal(formatted.text.join(' ').includes('**'), false)
})

test('LinkedIn gets one plain-text post and warns about removed inline images', () => {
  const formatted = formatLinkedInText({
    text: ['# Title\n\nPart **one**', '![Shot](./shot.png)\n\nPart two'],
  })
  assert.deepEqual(formatted.text, ['Title\n\nPart one\n\nPart two'])
  assert.ok(formatted.warnings.some((warning) => warning.includes('joined')))
  assert.ok(formatted.warnings.some((warning) => warning.includes('inline images')))
})

test('Markdown destinations keep the saved Markdown', () => {
  ;['github-releases', 'project-website', 'manual'].forEach((id) => {
    const adapter = defaultPublishingRegistry.get(id)
    assert.ok(adapter, id)
    assert.equal(adapter.formatText, undefined)
  })
  assert.ok(defaultPublishingRegistry.get('x')?.formatText)
  assert.ok(defaultPublishingRegistry.get('linkedin')?.formatText)
})
