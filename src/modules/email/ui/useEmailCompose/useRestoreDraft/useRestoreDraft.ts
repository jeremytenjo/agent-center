import { useEffect, useRef } from 'react'
import type { OutboxDraft } from '../../../../../schemas/email.schema'
function decodeAttachment(data: string) {
  const bytes = atob(data)
  const result = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) result[i] = bytes.charCodeAt(i)
  return result
}

export function useRestoreDraft(props: {
  recovered: OutboxDraft | undefined
  attachmentsReady: boolean
  draftKey: string
  recipient: { setTo: (value: string) => void }
  copies: { setCc: (value: string) => void; setBcc: (value: string) => void }
  setAttachments: (files: File[]) => void
}) {
  const { recovered, attachmentsReady, draftKey, recipient, copies, setAttachments } =
    props
  const restored = useRef(false)
  useEffect(() => {
    if (!recovered || !attachmentsReady || restored.current) return
    restored.current = true
    const key = draftKey + ':restored'
    try {
      if (localStorage.getItem(key)) return
    } catch {
      /* Restore from the server when storage is unavailable. */
    }
    const input = recovered.input
    recipient.setTo(input.to ?? '')
    copies.setCc(input.cc ?? '')
    if (recovered.kind === 'message') copies.setBcc(recovered.input.bcc ?? '')
    setAttachments(
      (input.attachments ?? []).map(
        (file) =>
          new File([decodeAttachment(file.dataBase64)], file.filename, {
            type: file.mimeType,
          }),
      ),
    )
    try {
      localStorage.setItem(key, '1')
    } catch {
      /* The server retains the original. */
    }
  }, [recovered, attachmentsReady, draftKey, recipient, copies, setAttachments])
  const reply = recovered?.kind === 'reply' ? recovered : null
  return reply
    ? {
        reply:
          [
            reply.input.reviewedTarget?.to ?? reply.input.to,
            reply.input.reviewedTarget?.cc ?? reply.input.cc,
          ]
            .filter(Boolean)
            .join(', ') || 'Original thread',
      }
    : {}
}
