import type {
  EmailMessage,
  EmailThreadSummary,
} from '../../../../../schemas/email.schema'

const FORWARD_PREFIX = /^(fwd|fw):/i

/** Builds a `Fwd:` subject and standard forwarded message body from a thread. */
export function formatForwardedEmail(props: {
  messages: readonly EmailMessage[]
  summary?: EmailThreadSummary | null
}): { subject: string; body: string } {
  const latest = props.messages.at(-1)
  const rawSubject = latest?.subject || props.summary?.subject || '(no subject)'
  const subject = FORWARD_PREFIX.test(rawSubject.trim())
    ? rawSubject.trim()
    : `Fwd: ${rawSubject.trim()}`

  const from = latest?.from || props.summary?.from || ''
  const date = latest?.date || props.summary?.date || ''
  const to = latest?.to || props.summary?.to || ''
  const cc = latest?.cc || ''
  const content = latest?.body || props.summary?.snippet || ''

  const headerLines = [
    '---------- Forwarded message ---------',
    ...(from ? [`From: ${from}`] : []),
    ...(date ? [`Date: ${date}`] : []),
    `Subject: ${rawSubject}`,
    ...(to ? [`To: ${to}`] : []),
    ...(cc ? [`Cc: ${cc}`] : []),
  ]

  return {
    subject,
    body: `\n\n${headerLines.join('\n')}${content ? `\n\n${content}` : ''}`,
  }
}
