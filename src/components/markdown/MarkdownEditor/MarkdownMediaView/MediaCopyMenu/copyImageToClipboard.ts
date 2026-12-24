/**
 * Puts an image on the clipboard as a picture other apps can paste. The
 * clipboard takes PNG, so other formats are redrawn as PNG first.
 */
export async function copyImageToClipboard(props: { url: string }): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write)
    throw new Error('This browser cannot copy images.')
  const response = await fetch(props.url)
  if (!response.ok) throw new Error('Could not load the image.')
  const blob = await response.blob()
  const png = blob.type === 'image/png' ? blob : await toPng(blob)
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
}

async function toPng(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (png) => (png ? resolve(png) : reject(new Error('Could not convert the image.'))),
      'image/png',
    ),
  )
}
