import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { MarkdownEditor } from '../../src/components/markdown/MarkdownEditor/MarkdownEditor'

test('the editor displays images, videos, audio and attachments inline', async () => {
  const media = (name: string) => `/media/${name}`
  const screen = await render(
    <MarkdownEditor
      ariaLabel='Post body'
      value={[
        '![Photo](./photo.png)',
        '',
        '![Product demo](./demo.mp4)',
        '',
        '![Voice note](./voice.mp3)',
        '',
        '![Manual](./guide.pdf)',
      ].join('\n')}
      onChange={() => undefined}
      resolveImageUrl={(source) => media(source.replace(/^\.\//, ''))}
    />,
  )
  await expect
    .poll(() => screen.container.querySelector('img')?.getAttribute('src'))
    .toBe('/media/photo.png')
  const video = screen.container.querySelector('video')
  const audio = screen.container.querySelector('audio')
  const attachment = screen.container.querySelector(
    '[data-markdown-src="./guide.pdf"][data-media-kind="pdf"]',
  )
  expect(video?.getAttribute('src')).toBe('/media/demo.mp4')
  expect(video?.getAttribute('controls')).not.toBeNull()
  expect(video?.getAttribute('aria-label')).toBe('Product demo')
  expect(audio?.getAttribute('src')).toBe('/media/voice.mp3')
  expect(audio?.getAttribute('controls')).not.toBeNull()
  expect(audio?.getAttribute('aria-label')).toBe('Voice note')
  // A PDF shows as a card with its name and a link that opens the file.
  expect(attachment?.querySelector('a')?.getAttribute('href')).toBe('/media/guide.pdf')
  expect(attachment?.textContent).toContain('Manual')
})
