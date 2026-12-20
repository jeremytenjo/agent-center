/**
 * Attachments travel base64-encoded in one JSON request, and Node cannot hold a
 * string much past 512 MB, so this is the transport's ceiling, not a product limit.
 */
export const maxAttachmentBytes = 300 * 1024 * 1024

/** The request body cap for messages that carry attachments. */
export const maxAttachmentRequestBytes =
  Math.ceil(maxAttachmentBytes / 3) * 4 + 1024 * 1024

export const attachmentLimitError = 'Attached files must total 300 MB or less.'

export function attachmentsFit(props: { files: File[] }): boolean {
  return props.files.reduce((total, file) => total + file.size, 0) <= maxAttachmentBytes
}

export async function encodeAttachments(props: {
  files: File[]
}): Promise<{ attachments: { name: string; data: string }[] }> {
  const attachments = await Promise.all(
    props.files.map(async (file) => {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
        reader.readAsDataURL(file)
      })
      return { name: file.name, data }
    }),
  )
  return { attachments }
}
