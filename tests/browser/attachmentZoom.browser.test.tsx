import { expect, test } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'

import { ChatImage } from '../../src/modules/conversations/ui/ChatAttachment/ChatAttachment'
import { AttachmentPreview } from '../../src/modules/conversations/ui/AttachmentPreview/AttachmentPreview'
import { QueuedAttachments } from '../../src/modules/conversations/ui/QueuedAttachments/QueuedAttachments'

/** A plain white PNG, so a stroke shows up as the only coloured pixels. */
async function whitePng(name: string): Promise<File> {
  const canvas = document.createElement('canvas')
  canvas.width = 400
  canvas.height = 300
  const context = canvas.getContext('2d')!
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob>((resolve) =>
    canvas.toBlob((value) => resolve(value!), 'image/png'),
  )
  return new File([blob], name, { type: 'image/png' })
}

async function pixelAt(file: File, x: number, y: number): Promise<number[]> {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d')!
  context.drawImage(bitmap, 0, 0)
  return [...context.getImageData(x, y, 1, 1).data]
}

test('a sent attachment opens in a dialog that zooms', async () => {
  const screen = await render(<QueuedAttachments files={[await whitePng('shot.png')]} />)
  await screen.getByRole('button', { name: 'Open attachment shot.png' }).click()
  await expect.element(screen.getByRole('img', { name: 'shot.png' })).toBeVisible()
  const reset = screen.getByRole('button', { name: 'Reset zoom' })
  await expect.element(reset).toBeDisabled()
  await screen.getByRole('button', { name: 'Zoom in' }).click()
  await expect.element(reset).toBeEnabled()
  await expect.element(screen.getByText('100%')).not.toBeInTheDocument()
})

test('a chat image preview closes from a button on a phone-sized screen', async () => {
  await page.viewport(390, 844)
  const file = await whitePng('chat.png')
  const src = URL.createObjectURL(file)
  try {
    const screen = await render(<ChatImage src={src} alt='chat.png' />)
    await screen.getByRole('button', { name: 'Open image preview' }).click()
    const close = screen.getByRole('button', { name: 'Close preview' })
    await expect.element(close).toBeVisible()
    expect(close.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(16)
    await close.click()
    await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument()
  } finally {
    URL.revokeObjectURL(src)
    await page.viewport(1280, 800)
  }
})

test('a stroke drawn while zoomed in lands where it was drawn on the saved image', async () => {
  let saved: File | null = null
  const screen = await render(
    <AttachmentPreview
      file={await whitePng('draft.png')}
      onRemove={() => undefined}
      onReplace={(file) => {
        saved = file
      }}
    />,
  )
  await screen.getByRole('button', { name: 'Preview draft.png' }).click()
  const image = screen
    .getByRole('img', { name: 'draft.png' })
    .element() as HTMLImageElement
  await expect.poll(() => image.complete && image.naturalWidth).toBe(400)
  await screen.getByRole('button', { name: 'Zoom in' }).click()
  await screen.getByRole('button', { name: 'Zoom in' }).click()
  const canvas = screen.getByLabelText('Draw on image').element() as HTMLCanvasElement
  await expect
    .poll(() => canvas.getBoundingClientRect().width / canvas.offsetWidth)
    .toBeGreaterThan(1.2)

  // Draw a short stroke a quarter of the way in, away from the zoom centre.
  const bounds = canvas.getBoundingClientRect()
  const x = bounds.left + bounds.width / 4
  const y = bounds.top + bounds.height / 4
  const pointer = (type: string, dx: number) =>
    canvas.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        button: 0,
        pointerId: 1,
        pointerType: 'mouse',
        clientX: x + dx,
        clientY: y,
      }),
    )
  pointer('pointerdown', -2)
  pointer('pointermove', 2)
  pointer('pointerup', 2)

  await screen.getByRole('button', { name: 'Save annotated image' }).click()
  await expect.poll(() => saved).not.toBeNull()
  const [red, green, blue] = await pixelAt(saved!, 100, 75)
  expect(red).toBeGreaterThan(200)
  expect(green).toBeLessThan(120)
  expect(blue).toBeLessThan(120)
})
