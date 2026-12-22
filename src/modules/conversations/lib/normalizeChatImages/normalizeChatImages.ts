import { z } from 'zod'

import { apiPost } from '@agent-center/utils/api/api/api'

const convertedImageSchema = z.object({ data: z.string() })

/** Image formats macOS apps hand over that Chromium cannot display. */
const unviewableImage = /\.(heic|heif|tiff?)$/i

export function needsImageConversion(file: File): boolean {
  return /^image\/(heic|heif|tiff)/.test(file.type) || unviewableImage.test(file.name)
}

async function base64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(binary)
}

async function toJpeg(file: File): Promise<File> {
  const { data } = await apiPost({
    path: '/api/attachments/convert-image',
    body: { data: await base64(file) },
    schema: convertedImageSchema,
  })
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
  const name = `${file.name.replace(/\.[^.]+$/, '') || 'image'}.jpg`
  return new File([bytes], name, { type: 'image/jpeg', lastModified: file.lastModified })
}

/**
 * Drops empty files (a drag whose source never delivered its data) and converts
 * HEIC and TIFF images to JPEG. A file that fails to convert is kept as it is.
 */
export async function normalizeChatImages(files: File[]): Promise<File[]> {
  return Promise.all(
    files
      .filter((file) => file.size > 0)
      .map((file) =>
        needsImageConversion(file) ? toJpeg(file).catch(() => file) : file,
      ),
  )
}
