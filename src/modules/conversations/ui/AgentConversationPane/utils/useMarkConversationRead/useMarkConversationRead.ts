import { useEffect, useRef } from 'react'

import { apiPost } from '../../../../../../utils/api/api/api'

/**
 * Marks the conversation read while it is actually on screen, including the
 * reply that arrives after the person opened it, and reports a run that
 * finished while the conversation was open.
 */
export function useMarkConversationRead(props: {
  loaded: boolean
  unread: boolean | undefined
  busy: boolean
  conversationId: string
  inboxPath: string
  refresh: () => unknown
  onSettled?: () => void
}) {
  const onSettled = useRef(props.onSettled)
  onSettled.current = props.onSettled
  const wasBusy = useRef(false)

  useEffect(() => {
    if (!props.loaded) return
    const finishedWhileOpen = wasBusy.current && !props.busy
    wasBusy.current = props.busy
    if (finishedWhileOpen) onSettled.current?.()
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    if (!props.unread && !finishedWhileOpen) return
    void apiPost({ path: props.inboxPath, body: { action: 'read' } })
      .then(() => props.refresh())
      .catch(() => undefined)
  }, [props.unread, props.busy, props.conversationId])
}
