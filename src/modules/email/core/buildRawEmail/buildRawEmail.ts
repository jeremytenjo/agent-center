import crypto from 'node:crypto'

import type { EmailOutgoingAttachment } from '../../../../schemas/email.schema'

const encodeBase64Url = (value: string): string =>
  Buffer.from(value, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')

const sanitizeHeaderValue = (value: string): string =>
  value.replace(/[\r\n"]+/g, ' ').trim() || 'attachment'

const wrapBase64 = (value: string): string =>
  value.replace(/.{1,76}/g, '$&\r\n').trimEnd()

/** Builds an RFC 2822 raw MIME email and its base64url form, with optional attachments. */
export function buildRawEmail(props: {
  to: string
  cc?: string
  /** Gmail delivers to Bcc and leaves it out of the copies recipients get. */
  bcc?: string
  subject: string
  body: string
  inReplyTo?: string
  references?: string
  attachments?: EmailOutgoingAttachment[]
}): { raw: string; mime: string } {
  const cc = props.cc?.replace(/[\r\n]+/g, ' ').trim()
  const bcc = props.bcc?.replace(/[\r\n]+/g, ' ').trim()
  const headers = [
    `To: ${props.to}`,
    ...(cc ? [`Cc: ${cc}`] : []),
    ...(bcc ? [`Bcc: ${bcc}`] : []),
    `Subject: ${props.subject}`,
    'MIME-Version: 1.0',
    ...(props.inReplyTo ? [`In-Reply-To: ${props.inReplyTo}`] : []),
    ...(props.references ? [`References: ${props.references}`] : []),
  ]
  const attachments = props.attachments ?? []
  if (attachments.length === 0) {
    const mime = [
      ...headers,
      'Content-Type: text/plain; charset="UTF-8"',
      '',
      props.body,
    ].join('\r\n')
    return { raw: encodeBase64Url(mime), mime }
  }
  const boundary = `ac_${crypto.randomBytes(12).toString('hex')}`
  const parts: string[] = [
    [
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      props.body,
    ].join('\r\n'),
    ...attachments.map((attachment) => {
      const name = sanitizeHeaderValue(attachment.filename)
      const mimeType =
        sanitizeHeaderValue(attachment.mimeType) || 'application/octet-stream'
      return [
        `--${boundary}`,
        `Content-Type: ${mimeType}; name="${name}"`,
        `Content-Disposition: attachment; filename="${name}"`,
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(attachment.dataBase64),
      ].join('\r\n')
    }),
    `--${boundary}--`,
  ]
  const mime = [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    ...parts,
  ].join('\r\n')
  return { raw: encodeBase64Url(mime), mime }
}

/** Wraps raw RFC 2822 MIME + metadata for Gmail's `/upload/.../messages/send?uploadType=multipart`. */
export function buildGmailMultipartUpload(props: { mime: string; threadId?: string }): {
  contentType: string
  body: string
} {
  const boundary = `ac_upload_${crypto.randomBytes(12).toString('hex')}`
  const metadata = JSON.stringify(props.threadId ? { threadId: props.threadId } : {})
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: message/rfc822',
    '',
    props.mime,
    `--${boundary}--`,
  ].join('\r\n')
  return { contentType: `multipart/related; boundary=${boundary}`, body }
}
