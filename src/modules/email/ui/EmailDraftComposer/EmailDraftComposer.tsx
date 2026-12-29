import { useEffect, useState } from 'react'
import type { EmailDraft } from '../../../../schemas/email.schema'
import { EmailComposeDialog } from '../EmailComposeDialog/EmailComposeDialog'
import { notifyEmailChanged } from '../emailData/emailData'
import { openGmailDraft } from '../utils/emailDraftApi/emailDraftApi'
import { forgetComposerDraft } from '../utils/emailDraftStore/emailDraftStore'

/**
 * A Gmail draft from the Drafts folder, open in the composer. Its edits are
 * kept locally until Save draft updates the Gmail draft or Send sends it.
 */
export function EmailDraftComposer(props: {
  accountId: string
  accountLabel: string
  accountEmail?: string
  threadId: string
  /** The scope the inbox refreshes on a change. */
  scope: string
  onClose: () => void
  onError: (message: string) => void
}) {
  const [draft, setDraft] = useState<EmailDraft | null>(null)
  const { accountId, threadId } = props
  useEffect(() => {
    let cancelled = false
    void openGmailDraft({ accountId, threadId })
      .then((opened) => {
        if (!cancelled) setDraft(opened)
      })
      .catch((reason) => {
        if (cancelled) return
        props.onError(reason instanceof Error ? reason.message : String(reason))
        props.onClose()
      })
    return () => {
      cancelled = true
    }
  }, [accountId, threadId])
  if (!draft) return null
  const scope = `email-draft:${accountId}:${draft.draftId}`
  const settle = () => {
    forgetComposerDraft(scope)
    notifyEmailChanged({ scope: props.scope })
  }
  return (
    <EmailComposeDialog
      key={draft.draftId}
      open
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
      accountId={accountId}
      accountLabel={props.accountLabel}
      {...(props.accountEmail ? { accountEmail: props.accountEmail } : {})}
      title='Draft'
      draftScope={scope}
      recovered={{
        kind: 'message',
        input: {
          accountId,
          to: draft.to,
          cc: draft.cc,
          bcc: draft.bcc,
          subject: draft.subject,
          body: draft.body,
          attachments: draft.attachments,
        },
      }}
      initialSubject={draft.subject}
      initialBody={draft.body}
      gmailDraftId={draft.draftId}
      onDraftSaved={settle}
      onSent={settle}
    />
  )
}
