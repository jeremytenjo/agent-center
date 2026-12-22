import { useEffect } from 'react'
import useSWRInfinite from 'swr/infinite'

import { matchesApiEvent } from '@agent-center/utils/api/apiEvents/matchesApiEvent/matchesApiEvent'
import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '@agent-center/utils/api/apiEvents/subscribeApiEvents/subscribeApiEvents'
import {
  handoffOverviewSchema,
  type HandoffFilter,
  type HandoffOverview,
} from '@agent-center/schemas/handoffView.schema'
import { apiGet } from '@agent-center/utils/api/api/api'
import { HANDOFF_EVENTS, handoffOverviewPath } from '../useHandoffs/useHandoffs'

const MERGE_MS = 250
const FALLBACK_POLL_MS = 60_000

/**
 * The Handoffs panel's list, a page of initiatives at a time (the server's
 * cursor pagination). The summary comes from the first page, where the server
 * counts every record in scope. A `handoffs-changed` event or a reconnect
 * revalidates the loaded pages once per burst; polling happens only while the
 * event stream is down. Earlier pages stay on screen while they refresh.
 */
export function useHandoffOverviewPages(props: {
  conversationId: string | null
  filter: HandoffFilter
  enabled: boolean
}) {
  const result = useSWRInfinite<HandoffOverview>(
    (index: number, previous: HandoffOverview | null) => {
      if (!props.enabled) return null
      if (index > 0 && !previous?.nextCursor) return null
      return handoffOverviewPath({
        conversationId: props.conversationId,
        filter: props.filter,
        cursor: index > 0 ? previous?.nextCursor : null,
      }).path
    },
    (path: string) => apiGet<HandoffOverview>({ path, schema: handoffOverviewSchema }),
    { revalidateOnFocus: false, revalidateFirstPage: false, keepPreviousData: true },
  )
  const { mutate } = result
  useEffect(() => {
    let timer: number | undefined
    const refetch = (): void => {
      if (timer !== undefined) return
      timer = window.setTimeout(() => {
        timer = undefined
        void mutate()
      }, MERGE_MS)
    }
    const subscription = subscribeApiEvents({
      listener: (event) => {
        if (
          event.type === API_EVENTS_RECONNECTED ||
          matchesApiEvent({ event, filter: HANDOFF_EVENTS }).matches
        )
          refetch()
      },
    })
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'hidden' && !subscription.connected())
        void mutate()
    }, FALLBACK_POLL_MS)
    return () => {
      subscription.unsubscribe()
      window.clearInterval(interval)
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [mutate])
  const pages = result.data ?? []
  return {
    pages,
    first: pages[0] ?? null,
    error: result.error
      ? result.error instanceof Error
        ? result.error.message
        : String(result.error)
      : null,
    loading: result.isLoading,
    loadingMore: result.isValidating && result.size > pages.length,
    hasMore: Boolean(pages.at(-1)?.nextCursor),
    loadMore: () => void result.setSize(result.size + 1),
    refresh: () => void mutate(),
  }
}
