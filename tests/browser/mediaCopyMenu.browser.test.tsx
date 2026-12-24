import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'

import { MediaCopyMenu } from '../../src/components/markdown/MarkdownEditor/MarkdownMediaView/MediaCopyMenu/MediaCopyMenu'

// A 1×1 PNG.
const png = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (char) => char.charCodeAt(0),
)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('right-clicking an image in a note copies the image itself', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(png, { headers: { 'content-type': 'image/png' } })),
  )
  const write = vi.spyOn(navigator.clipboard, 'write').mockResolvedValue(undefined)
  const screen = await render(
    <MediaCopyMenu url='/api/project/media?path=hq/assets/shot.png' label='shot.png'>
      <div className='size-20 bg-muted'>image</div>
    </MediaCopyMenu>,
  )
  await userEvent.click(screen.getByText('image'), { button: 'right' })
  await screen.getByRole('menuitem', { name: 'Copy shot.png' }).click()
  await expect.element(screen.getByText('Image copied')).toBeVisible()
  expect(write).toHaveBeenCalledTimes(1)
  const [items] = write.mock.calls[0]!
  expect(items[0]!.types).toEqual(['image/png'])
})
