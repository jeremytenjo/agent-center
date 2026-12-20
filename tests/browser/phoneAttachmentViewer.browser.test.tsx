import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { PhoneAttachmentViewer } from '../../src/modules/phoneAccess/ui/PhoneAttachmentViewer/PhoneAttachmentViewer'

// Minimal 1x1 transparent PNG.
const pngBytes = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  ),
  (char) => char.charCodeAt(0),
)

// Minimal valid 1-page PDF document.
const buildMinimalPdf = (): Uint8Array => {
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\n',
  ]
  const encoder = new TextEncoder()
  let text = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((object) => {
    offsets.push(encoder.encode(text).byteLength)
    text += object
  })
  const xrefStart = encoder.encode(text).byteLength
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  offsets.forEach((offset) => {
    text += `${String(offset).padStart(10, '0')} 00000 n \n`
  })
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  return encoder.encode(text)
}

test('PhoneAttachmentViewer renders an image preview even when tagged application/octet-stream', async () => {
  const screen = await render(
    <PhoneAttachmentViewer
      attachment={{
        filename: 'photo.png',
        mimeType: 'application/octet-stream',
        size: pngBytes.byteLength,
      }}
      load={async () =>
        new File([pngBytes], 'photo.png', { type: 'application/octet-stream' })
      }
      onClose={() => undefined}
    />,
  )

  const image = screen.getByRole('img', { name: 'photo.png' })
  await expect.element(image).toBeVisible()
  const element = image.element() as HTMLImageElement
  await expect.poll(() => element.complete && element.naturalWidth).toBe(1)
  const blob = await fetch(element.src).then((response) => response.blob())
  expect(blob.type).toBe('image/png')

  const zoomGroup = screen.getByRole('group', { name: 'Image zoom' })
  await expect.element(zoomGroup).toBeVisible()
  await expect.element(screen.getByText('100%')).toBeVisible()
  const zoomIn = screen.getByRole('button', { name: 'Zoom in' })
  const resetZoom = screen.getByRole('button', { name: 'Reset zoom' })
  await expect.element(resetZoom).toBeDisabled()
  await zoomIn.click()
  await expect.element(resetZoom).toBeEnabled()
  await resetZoom.click()
  await expect.element(screen.getByText('100%')).toBeVisible()
})

test('PhoneAttachmentViewer renders a video element with resolved video/mp4 MIME type', async () => {
  const bytes = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])
  await render(
    <PhoneAttachmentViewer
      attachment={{
        filename: 'clip.mp4',
        mimeType: 'application/octet-stream',
        size: bytes.byteLength,
      }}
      load={async () =>
        new File([bytes], 'clip.mp4', { type: 'application/octet-stream' })
      }
      onClose={() => undefined}
    />,
  )

  await expect.poll(() => document.querySelector('video')).not.toBeNull()
  const video = document.querySelector('video')!
  expect(video.controls).toBe(true)
  expect(video.playsInline).toBe(true)
  expect(video.preload).toBe('metadata')
  const blob = await fetch(video.src).then((response) => response.blob())
  expect(blob.type).toBe('video/mp4')
})

test('PhoneAttachmentViewer renders a PDF page with pdf.js', async () => {
  const pdfBytes = buildMinimalPdf()
  await render(
    <PhoneAttachmentViewer
      attachment={{
        filename: 'offer.pdf',
        mimeType: 'application/pdf',
        size: pdfBytes.byteLength,
      }}
      load={async () =>
        new File([pdfBytes as BlobPart], 'offer.pdf', { type: 'application/pdf' })
      }
      onClose={() => undefined}
    />,
  )

  await expect
    .poll(() => document.querySelector('canvas[aria-label="Page 1"]'), {
      timeout: 10_000,
    })
    .not.toBeNull()
  const canvas = document.querySelector(
    'canvas[aria-label="Page 1"]',
  ) as HTMLCanvasElement
  await expect.poll(() => canvas.width > 0 && canvas.height > 0).toBe(true)
})
