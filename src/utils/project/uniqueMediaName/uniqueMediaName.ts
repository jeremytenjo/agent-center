/**
 * Pasted screenshots are usually all named `image.png`, and content media names
 * must be unique and portable, so each upload gets a slug plus a timestamp.
 */
export function uniqueMediaName(props: { fileName: string; now?: Date }): {
  name: string
} {
  const extension =
    props.fileName.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase() ?? 'png'
  const stem =
    props.fileName
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'image'
  const stamp = (props.now ?? new Date())
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '')
    .replace('T', '-')
  return { name: `${stem}-${stamp}.${extension === 'jpeg' ? 'jpg' : extension}` }
}
