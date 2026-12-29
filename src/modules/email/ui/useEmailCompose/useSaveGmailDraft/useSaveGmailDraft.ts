import { useState } from 'react'
import { encodeEmailAttachments } from '../../utils/emailAttachments/emailAttachments'
import { normalizeRecipientList } from '../../utils/emailRecipients/emailRecipients'
import { saveGmailDraft } from '../../utils/emailDraftApi/emailDraftApi'
import type { ComposedDraft } from '../../utils/emailDraftStore/emailDraftStore'

/** Save draft: stores the composer's message as a Gmail draft, then empties the composer. */
export function useSaveGmailDraft(props: {
  accountId: string | null
  /** The Gmail draft being edited, updated instead of creating another. */
  draftId?: string
  values: ComposedDraft
  clear: () => void
  setError: (message: string | null) => void
  onSaved?: () => void
}) {
  const [saving, setSaving] = useState(false)
  const saveDraft = async (): Promise<boolean> => {
    const { values } = props
    if (!props.accountId || saving) return false
    setSaving(true)
    props.setError(null)
    try {
      const list = (value: string) => normalizeRecipientList({ value }).value
      const { attachments } = await encodeEmailAttachments({ files: values.attachments })
      await saveGmailDraft({
        accountId: props.accountId,
        ...(props.draftId ? { draftId: props.draftId } : {}),
        ...(list(values.to) ? { to: list(values.to) } : {}),
        ...(list(values.cc) ? { cc: list(values.cc) } : {}),
        ...(list(values.bcc) ? { bcc: list(values.bcc) } : {}),
        subject: values.subject.trim(),
        body: values.body.trim(),
        ...(attachments.length ? { attachments } : {}),
      })
      props.clear()
      props.onSaved?.()
      return true
    } catch (reason) {
      props.setError(reason instanceof Error ? reason.message : String(reason))
      return false
    } finally {
      setSaving(false)
    }
  }
  return { savingDraft: saving, saveDraft }
}
