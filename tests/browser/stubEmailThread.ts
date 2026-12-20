import type { EmailMessage, EmailThreadSummary } from '../../src/schemas/email.schema'
import type { EmailThread } from '../../src/modules/email/ui/useEmailThread/useEmailThread'

/** A loaded thread for rendering the thread view without a server. */
export function stubEmailThread(props: {
  summary: Partial<EmailThreadSummary> & { id: string }
  messages: EmailMessage[]
}): EmailThread {
  const summary: EmailThreadSummary = {
    subject: '',
    snippet: '',
    from: '',
    to: '',
    date: '',
    messageCount: props.messages.length,
    unread: false,
    starred: false,
    labelIds: [],
    ...props.summary,
  }
  const noop = async (): Promise<void> => undefined
  return {
    resource: {} as EmailThread['resource'],
    messages: props.messages,
    summary,
    loading: false,
    error: null,
    busy: null,
    actionError: null,
    clearActionError: () => undefined,
    reply: noop,
    toggleStar: noop,
    toggleUnread: noop,
    archive: noop,
    trash: noop,
    openConversation: undefined,
  }
}
