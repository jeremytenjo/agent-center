import assert from 'node:assert/strict'
import test from 'node:test'
import { MarkdownManager } from '@tiptap/markdown'

import { markdownExtensions } from '../src/components/markdown/MarkdownEditor/utils/markdownExtensions'
import {
  CONTENT_ACCEPTED_MEDIA_TYPES,
  DEFAULT_ACCEPTED_MEDIA_TYPES,
  markdownMediaKind,
  matchesAcceptedMedia,
} from '../src/components/markdown/MarkdownEditor/utils/markdownMediaKind/markdownMediaKind'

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

test('video, audio and PDF media embeds round-trip as Markdown and render semantic elements', () => {
  const { extensions } = markdownExtensions({
    resolveImageUrl: (src) => `/api/content/media?name=${encodeURIComponent(src)}`,
  })
  const markdownManager = new MarkdownManager({ extensions })
  const source = [
    '![Project Wheel demo](project-wheel.mp4)',
    '',
    '![Podcast clip](./clip.mp3)',
    '',
    '![Release notes](./notes.pdf)',
  ].join('\n')
  const output = markdownManager.serialize(markdownManager.parse(source))
  assert.ok(output.includes('![Project Wheel demo](project-wheel.mp4)'))
  assert.ok(output.includes('![Podcast clip](./clip.mp3)'))
  assert.ok(output.includes('![Release notes](./notes.pdf)'))
  assert.equal(markdownManager.serialize(markdownManager.parse(output)), output)

  const mediaExtension = extensions.find((ext) => ext.name === 'image') as unknown as {
    config: {
      renderHTML: (ctx: {
        HTMLAttributes: Record<string, string>
      }) => [string, Record<string, unknown>, ...unknown[]]
    }
  }
  assert.ok(mediaExtension)

  const [videoTag, videoAttrs] = mediaExtension.config.renderHTML({
    HTMLAttributes: { src: 'project-wheel.mp4', alt: 'Demo' },
  })
  assert.equal(videoTag, 'video')
  assert.equal(videoAttrs.src, '/api/content/media?name=project-wheel.mp4')
  assert.equal(videoAttrs.controls, 'true')
  assert.equal(videoAttrs['aria-label'], 'Demo')

  const [audioTag, audioAttrs] = mediaExtension.config.renderHTML({
    HTMLAttributes: { src: './clip.mp3', alt: 'Clip' },
  })
  assert.equal(audioTag, 'audio')
  assert.equal(audioAttrs.src, '/api/content/media?name=.%2Fclip.mp3')
  assert.equal(audioAttrs.controls, 'true')

  const [pdfTag, pdfAttrs, pdfLabel] = mediaExtension.config.renderHTML({
    HTMLAttributes: { src: './notes.pdf', alt: 'Release notes' },
  })
  assert.equal(pdfTag, 'a')
  assert.equal(pdfAttrs.href, '/api/content/media?name=.%2Fnotes.pdf')
  assert.equal(pdfLabel, 'Release notes')
})

test('markdownMediaKind classifies media extensions and ignores query/hash suffixes', () => {
  assert.equal(markdownMediaKind({ src: 'project-wheel.mp4' }).kind, 'video')
  assert.equal(markdownMediaKind({ src: './demo.webm#t=5' }).kind, 'video')
  assert.equal(markdownMediaKind({ src: 'audio.wav?v=2' }).kind, 'audio')
  assert.equal(markdownMediaKind({ src: 'spec.pdf' }).kind, 'pdf')
  assert.equal(markdownMediaKind({ src: './shot.png' }).kind, 'image')
  assert.equal(markdownMediaKind({ src: 'https://example.com/photo' }).kind, 'image')
})

test('matchesAcceptedMedia checks MIME types and falls back to filename extension', () => {
  const mp4WithMime = new File([''], 'demo.mp4', { type: 'video/mp4' })
  const movWithoutMime = new File([''], 'demo.mov', { type: '' })
  const pngWithMime = new File([''], 'shot.png', { type: 'image/png' })

  assert.equal(
    matchesAcceptedMedia({ file: mp4WithMime, accept: DEFAULT_ACCEPTED_MEDIA_TYPES })
      .accepted,
    false,
  )
  assert.equal(
    matchesAcceptedMedia({ file: mp4WithMime, accept: CONTENT_ACCEPTED_MEDIA_TYPES })
      .accepted,
    true,
  )
  assert.equal(
    matchesAcceptedMedia({ file: movWithoutMime, accept: CONTENT_ACCEPTED_MEDIA_TYPES })
      .accepted,
    true,
  )
  assert.equal(
    matchesAcceptedMedia({ file: pngWithMime, accept: DEFAULT_ACCEPTED_MEDIA_TYPES })
      .accepted,
    true,
  )
})
