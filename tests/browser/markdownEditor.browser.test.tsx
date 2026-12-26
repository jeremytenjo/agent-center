import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'

import { MarkdownEditor } from '../../src/components/markdown/MarkdownEditor/MarkdownEditor'

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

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

test('double-clicking an image opens a zoomable preview dialog', async () => {
  const screen = await render(
    <MarkdownEditor
      ariaLabel='Note body'
      value='![Screenshot](./screenshot.png)'
      onChange={() => undefined}
      resolveImageUrl={() => TINY_PNG}
    />,
  )
  const image = screen.getByRole('img', { name: 'Screenshot' })
  await expect.element(image).toBeVisible()
  await image.dblClick()

  const dialog = page.getByRole('dialog')
  await expect.element(dialog).toBeVisible()
  await expect.element(dialog.getByRole('group', { name: 'Image zoom' })).toBeVisible()
  await expect.element(dialog.getByText('100%')).toBeVisible()

  await dialog.getByRole('button', { name: 'Zoom in' }).click()
  await expect
    .poll(() => dialog.getByRole('group', { name: 'Image zoom' }).element().textContent)
    .not.toBe('100%')

  await dialog.getByRole('button', { name: 'Close preview' }).click()
  await expect.element(dialog).not.toBeInTheDocument()
})
