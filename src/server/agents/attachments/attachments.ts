import {
  attachmentLimitError,
  maxAttachmentBytes,
} from '../../../modules/conversations/core/chatAttachments/chatAttachments'

export type PendingAttachment = { name: string; data: string }

export function decodeAttachments(props: { attachments: PendingAttachment[] }): {
  files: { name: string; data: Buffer }[]
} {
  let total = 0
  const files = props.attachments.map((file) => {
    if (file.data.length > Math.ceil(maxAttachmentBytes / 3) * 4)
      throw new Error(attachmentLimitError)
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
  if (total > maxAttachmentBytes) throw new Error(attachmentLimitError)
  return { files }
}
