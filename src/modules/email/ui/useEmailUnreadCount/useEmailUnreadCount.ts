import { useEffect } from 'react'
import useSWR from 'swr'

import { apiGet } from '../../../../utils/api/api/api'
import { matchesApiEvent } from '../../../../utils/api/apiEvents/matchesApiEvent/matchesApiEvent'
import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '../../../../utils/api/apiEvents/subscribeApiEvents/subscribeApiEvents'
import {
  EMAIL_EVENTS,
  emailThreadsPath,
  type EmailAccountsResponse,
  type EmailThreadsResponse,
} from '../utils/emailApi/emailApi'

/** Unread threads counted per account; more than this shows as `50+`. */
const UNREAD_PAGE = 50
const REFRESH_MS = 2 * 60 * 1000

export type EmailUnreadCount = { count: number; more: boolean }

async function loadUnreadCount(): Promise<EmailUnreadCount> {
  const { accounts } = await apiGet<EmailAccountsResponse>({
    path: '/api/email/accounts',
  })
  const pages = await Promise.allSettled(
    accounts.map((account) =>
      apiGet<EmailThreadsResponse>({
        path: emailThreadsPath({
          accountId: account.id,
          folder: 'unread',
          maxResults: UNREAD_PAGE,
        }),
      }),
    ),
  )
  return pages.reduce<EmailUnreadCount>(
    (total, page) =>
      page.status === 'fulfilled'
        ? {
            count: total.count + page.value.threads.length,
            more: total.more || Boolean(page.value.nextPageToken),
          }
        : total,
    { count: 0, more: false },
  )
}

/**
 * Unread inbox threads across every connected account, for a badge on the
 * Email entry. Refreshes when mail changes on the server and every few minutes.
 */
export function useEmailUnreadCount(props: { enabled?: boolean } = {}): EmailUnreadCount {
  const enabled = props.enabled ?? true
  const resource = useSWR(enabled ? ['email-unread-count'] : null, loadUnreadCount, {
    refreshInterval: REFRESH_MS,
    revalidateOnFocus: true,
    keepPreviousData: true,
  })
  const { mutate } = resource
  useEffect(() => {
    if (!enabled) return
    const subscription = subscribeApiEvents({
      listener: (event) => {
        if (
          event.type === API_EVENTS_RECONNECTED ||
          matchesApiEvent({ event, filter: EMAIL_EVENTS }).matches
        )
          void mutate()
      },
    })
    return () => subscription.unsubscribe()
  }, [enabled, mutate])
  return resource.data ?? { count: 0, more: false }
}
