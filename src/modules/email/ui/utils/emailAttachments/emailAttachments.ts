import type { EmailOutgoingAttachment } from '../../../../../schemas/email.schema'

export const MAX_EMAIL_ATTACHMENTS = 10
export const MAX_EMAIL_ATTACHMENTS_BYTES = 25 * 1024 * 1024

/** Validates a candidate list of email attachments against count and total-size limits. */
export function validateEmailAttachments(props: {
  files: File[]
}): { ok: true } | { ok: false; message: string } {
  if (props.files.length > MAX_EMAIL_ATTACHMENTS)
    return {
      ok: false,
      message: `Attach up to ${MAX_EMAIL_ATTACHMENTS} files per email.`,
    }
  const totalBytes = props.files.reduce((sum, file) => sum + file.size, 0)
  if (totalBytes > MAX_EMAIL_ATTACHMENTS_BYTES)
    return {
      ok: false,
      message: 'Attachments must be 25 MB or less in total.',
    }
  return { ok: true }
}

const fileToBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.readAsDataURL(file)
  })

/** Encodes browser `File` objects for the email send/reply API. */
export async function encodeEmailAttachments(props: {
  files: File[]
}): Promise<{ attachments: EmailOutgoingAttachment[] }> {
  const attachments = await Promise.all(
    props.files.map(async (file) => ({
      filename: file.name || 'attachment',
      mimeType: file.type || 'application/octet-stream',
      dataBase64: await fileToBase64(file),
    })),
  )
  return { attachments }
}
