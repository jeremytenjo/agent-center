import { useCallback, useState } from 'react'

import type {
  EmailAccount,
  EmailReplyMode,
  EmailThreadSummary,
} from '../../../../../../schemas/email.schema'
import { EmailThreadView } from '../../../EmailThreadView/EmailThreadView'
import type { EmailInbox } from '../../../useEmailInbox/useEmailInbox'
import { useEmailThread } from '../../../useEmailThread/useEmailThread'
import { useInboxShortcuts } from '../useInboxShortcuts/useInboxShortcuts'

/** The reading pane for one thread, with the thread's own shortcuts. */
export function ReadingPane(props: {
  account: EmailAccount
  threadId: string
  summary: EmailThreadSummary | null
  inbox: EmailInbox
  contactPhotoEmails: ReadonlySet<string>
  onRemoved: () => void
  onBack: () => void
  onStatus: (message: string) => void
}) {
  const [replyFocus, setReplyFocus] = useState(0)
  const thread = useEmailThread({
    accountId: props.account.id,
    threadId: props.threadId,
    summary: props.summary,
    inbox: props.inbox,
    onRemoved: props.onRemoved,
  })
  const reply = async (
    body: string,
    files?: File[],
    mode: EmailReplyMode = 'reply-all',
  ): Promise<void> => {
    await thread.reply(body, files, mode)
    props.onStatus('Reply sent')
  }
  useInboxShortcuts(
    useCallback(
      (event: KeyboardEvent) => {
        const actions: Record<string, () => unknown> = {
          e: thread.archive,
          '#': thread.trash,
          u: thread.toggleUnread,
          s: thread.toggleStar,
          r: () => setReplyFocus((count) => count + 1),
        }
        const action = actions[event.key]
        if (action) {
          event.preventDefault()
          void action()
        } else if (event.key === 'Escape') props.onBack()
      },
      [thread, props],
    ),
  )
  return (
    <EmailThreadView
      accountId={props.account.id}
      accountEmail={props.account.email || props.account.label}
      contactPhotoEmails={props.contactPhotoEmails}
      thread={{ ...thread, reply }}
      threadId={props.threadId}
      replyFocusTrigger={replyFocus}
      onBack={props.onBack}
      onStatus={props.onStatus}
    />
  )
}
