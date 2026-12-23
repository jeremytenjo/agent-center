import { findEmailAccount } from '../../emailAccounts/emailAccounts'
import { gmailCall } from '../utils/gmailCall/gmailCall'
import { setArchivedSentThread } from '../../archivedSentThreads/archivedSentThreads'
import { forgetThreadSummary } from '../threadSummaryCache/threadSummaryCache'

/** Applies an inbox label change to a thread. */
async function setThreadInbox(props: {
  root: string
  accountId: string
  threadId: string
  inInbox: boolean
}): Promise<void> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const body = props.inInbox ? { addLabelIds: ['INBOX'] } : { removeLabelIds: ['INBOX'] }
  await gmailCall<unknown>({
    account,
    oauth: {
      method: 'POST',
      path: `/threads/${encodeURIComponent(props.threadId)}/modify`,
      body,
    },
    gws: [
      'gmail',
      'users',
      'threads',
      'modify',
      '--params',
      JSON.stringify({ userId: 'me', id: props.threadId }),
      '--json',
      JSON.stringify(body),
    ],
  })
  // A thread you started has no INBOX label to remove, so remember the
  // archive locally too; adding INBOX back makes Gmail authoritative again.
  await setArchivedSentThread({
    root: props.root,
    accountId: account.id,
    threadId: props.threadId,
    archived: !props.inInbox,
  })
  forgetThreadSummary({ accountKey: account.id, threadId: props.threadId })
}

/** Archives a thread by removing the INBOX label. */
export async function archiveEmailThread(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<{ archived: true }> {
  await setThreadInbox({ ...props, inInbox: false })
  return { archived: true }
}

/** Moves an archived thread back to the inbox by adding the INBOX label. */
export async function unarchiveEmailThread(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<{ archived: false }> {
  await setThreadInbox({ ...props, inInbox: true })
  return { archived: false }
}

/** Moves a thread to Trash. */
export async function trashEmailThread(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<{ trashed: true }> {
  await setThreadTrashed({ ...props, trashed: true })
  return { trashed: true }
}

/** Takes a thread back out of Trash, the undo of `trashEmailThread`. */
export async function untrashEmailThread(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<{ trashed: false }> {
  await setThreadTrashed({ ...props, trashed: false })
  return { trashed: false }
}

async function setThreadTrashed(props: {
  root: string
  accountId: string
  threadId: string
  trashed: boolean
}): Promise<void> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const action = props.trashed ? 'trash' : 'untrash'
  await gmailCall<unknown>({
    account,
    oauth: {
      method: 'POST',
      path: `/threads/${encodeURIComponent(props.threadId)}/${action}`,
    },
    gws: [
      'gmail',
      'users',
      'threads',
      action,
      '--params',
      JSON.stringify({ userId: 'me', id: props.threadId }),
    ],
  })
  forgetThreadSummary({ accountKey: account.id, threadId: props.threadId })
}

/** Updates UNREAD and/or STARRED labels on a thread. */
export async function modifyEmailThreadLabels(props: {
  root: string
  accountId: string
  threadId: string
  unread?: boolean
  starred?: boolean
}): Promise<{ updated: true }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const addLabelIds: string[] = []
  const removeLabelIds: string[] = []
  if (props.unread === true) addLabelIds.push('UNREAD')
  if (props.unread === false) removeLabelIds.push('UNREAD')
  if (props.starred === true) addLabelIds.push('STARRED')
  if (props.starred === false) removeLabelIds.push('STARRED')
  if (!addLabelIds.length && !removeLabelIds.length) return { updated: true }
  const body = {
    ...(addLabelIds.length ? { addLabelIds } : {}),
    ...(removeLabelIds.length ? { removeLabelIds } : {}),
  }
  await gmailCall<unknown>({
    account,
    oauth: {
      method: 'POST',
      path: `/threads/${encodeURIComponent(props.threadId)}/modify`,
      body,
    },
    gws: [
      'gmail',
      'users',
      'threads',
      'modify',
      '--params',
      JSON.stringify({ userId: 'me', id: props.threadId }),
      '--json',
      JSON.stringify(body),
    ],
  })
  forgetThreadSummary({ accountKey: account.id, threadId: props.threadId })
  return { updated: true }
}
