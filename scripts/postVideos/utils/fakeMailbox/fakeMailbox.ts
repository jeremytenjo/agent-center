import type { Page } from '@playwright/test'

import type {
  EmailAccount,
  EmailMessage,
  EmailThreadSummary,
} from '../../../../src/schemas/email.schema'

export type FakeThread = {
  summary: EmailThreadSummary
  messages: EmailMessage[]
}

export type FakeMailbox = Record<string, { account: EmailAccount; threads: FakeThread[] }>

/**
 * Serves fictional accounts and threads to the real email UI, so a post video
 * never shows a real inbox. Replies, stars, reads and archives change the
 * fictional data the way the Gmail API would.
 */
export async function fakeMailbox(props: {
  page: Page
  mailbox: FakeMailbox
}): Promise<void> {
  const mailbox = props.mailbox
  const findThread = (accountId: string, threadId: string) =>
    mailbox[accountId]?.threads.find((thread) => thread.summary.id === threadId)
  await props.page.route(/\/api\/email\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^.*\/api\/email/, '')
    const accountId = url.searchParams.get('accountId') ?? ''
    const body = (request.postDataJSON?.() ?? {}) as Record<string, unknown>
    const threadMatch = /^\/threads\/([^/]+)(\/.*)?$/.exec(path)
    if (path === '/accounts')
      return route.fulfill({
        json: {
          accounts: Object.values(mailbox).map((entry) => entry.account),
          detectedClis: [],
        },
      })
    if (path === '/threads') {
      const folder = url.searchParams.get('folder') ?? 'inbox'
      const threads = (mailbox[accountId]?.threads ?? [])
        .map((thread) => thread.summary)
        .filter((summary) =>
          folder === 'unread'
            ? summary.unread
            : folder === 'starred'
              ? summary.starred
              : folder === 'sent'
                ? summary.labelIds.includes('SENT')
                : folder === 'all'
                  ? true
                  : summary.labelIds.includes('INBOX'),
        )
      return route.fulfill({ json: { threads } })
    }
    // Starting the thread's assistant conversation needs no Gmail: the real server does it.
    if (threadMatch?.[2] === '/conversation') return route.continue()
    if (threadMatch) {
      const thread = findThread(String(body.accountId ?? accountId), threadMatch[1])
      if (!thread) return route.fulfill({ status: 404, json: { error: 'Not found' } })
      const action = threadMatch[2] ?? ''
      if (action === '') return route.fulfill({ json: { messages: thread.messages } })
      if (action === '/reply') {
        const account = mailbox[String(body.accountId)]?.account
        const last = thread.messages.at(-1)
        const text = String(body.body ?? '')
        thread.messages.push({
          id: `sent-${thread.messages.length + 1}`,
          threadId: thread.summary.id,
          from: `${account?.label ?? 'Me'} <${account?.email ?? ''}>`,
          to: last?.from ?? '',
          subject: `Re: ${thread.summary.subject}`,
          date: new Date().toUTCString(),
          snippet: text.slice(0, 120),
          body: text,
          labelIds: ['SENT'],
          attachments: [],
        })
        thread.summary.messageCount = thread.messages.length
        thread.summary.snippet = text.slice(0, 120)
        return route.fulfill({
          json: { sent: true, id: `sent-${thread.messages.length}` },
        })
      }
      if (action === '/labels') {
        if (typeof body.unread === 'boolean') thread.summary.unread = body.unread
        if (typeof body.starred === 'boolean') thread.summary.starred = body.starred
        return route.fulfill({ json: { updated: true } })
      }
      if (action === '/archive') {
        thread.summary.labelIds = thread.summary.labelIds.filter(
          (label) => label !== 'INBOX',
        )
        return route.fulfill({ json: { archived: true } })
      }
      if (action === '/unarchive') {
        thread.summary.labelIds = [...thread.summary.labelIds, 'INBOX']
        return route.fulfill({ json: { archived: false } })
      }
      return route.fulfill({ json: {} })
    }
    if (path === '/contacts')
      return route.fulfill({ json: { contacts: [], status: 'ok' } })
    if (path === '/contact-photos') return route.fulfill({ json: { emails: [] } })
    return route.continue()
  })
}

/** A message in a fictional thread. Pass `sent` for the account's own messages. */
export function fakeMessage(props: {
  id: string
  threadId: string
  from: string
  to: string
  subject: string
  date: string
  body: string
  sent?: boolean
  cc?: string
}): EmailMessage {
  return {
    id: props.id,
    threadId: props.threadId,
    from: props.from,
    to: props.to,
    ...(props.cc ? { cc: props.cc } : {}),
    subject: props.subject,
    date: props.date,
    snippet: props.body.split('\n')[0].slice(0, 120),
    body: props.body,
    labelIds: props.sent ? ['SENT'] : ['INBOX'],
    attachments: [],
  }
}

/** A thread summary that matches its messages. */
export function fakeThread(props: {
  id: string
  subject: string
  messages: EmailMessage[]
  unread?: boolean
  starred?: boolean
}): FakeThread {
  const last = props.messages.at(-1)!
  const first = props.messages[0]
  return {
    summary: {
      id: props.id,
      subject: props.subject,
      snippet: last.snippet,
      from: last.labelIds.includes('SENT') ? first.from : last.from,
      to: last.to,
      date: last.date,
      messageCount: props.messages.length,
      unread: props.unread ?? false,
      starred: props.starred ?? false,
      labelIds: ['INBOX', ...(props.unread ? ['UNREAD'] : [])],
    },
    messages: props.messages,
  }
}
