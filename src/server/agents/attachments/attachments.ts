export type PendingAttachment = { name: string; data: string }

export function decodeAttachments(props: { attachments: PendingAttachment[] }): {
  files: { name: string; data: Buffer }[]
} {
  if (props.attachments.length > 5)
    throw new Error('Select up to five files with a combined size of 4 MB or less.')
  let total = 0
  const files = props.attachments.map((file) => {
    if (file.data.length > Math.ceil((4 * 1024 * 1024) / 3) * 4)
      throw new Error('Select up to five files with a combined size of 4 MB or less.')
    if (
      !file.name ||
      file.name.length > 255 ||
      /[\r\n]/.test(file.name) ||
      file.data.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(file.data)
    )
      throw new Error('Invalid attachment.')
    const data = Buffer.from(file.data, 'base64')
    if (data.toString('base64') !== file.data) throw new Error('Invalid attachment.')
    total += data.length
    return { name: file.name, data }
  })
  if (total > 4 * 1024 * 1024)
    throw new Error('Select up to five files with a combined size of 4 MB or less.')
  return { files }
}
