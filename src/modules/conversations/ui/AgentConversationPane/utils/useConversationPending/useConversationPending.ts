import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'

import type { AgentConversation } from '../../../../../../schemas/agentType.schema'

/**
 * The work state shown between sending and the server reporting `busy`, so the
 * gap never looks like a dropped message. It clears when the run starts, when a
 * reply newer than the send arrives, or after 30 seconds.
 */
export function useConversationPending(props: {
  pendingSince: string | null
  setPendingSince: Dispatch<SetStateAction<string | null>>
  busy: boolean
  messages: AgentConversation['messages'] | undefined
}) {
  const { pendingSince, setPendingSince } = props
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const begin = (): void => {
    setPendingSince(new Date().toISOString())
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setPendingSince(null), 30_000)
  }
  const clear = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setPendingSince(null)
  }

  useEffect(() => {
    if (!props.busy) return
    clear()
  }, [props.busy])
  useEffect(() => {
    if (!pendingSince) return
    const last = props.messages?.at(-1)
    if (!last || last.role === 'user') return
    if (last.createdAt >= pendingSince) clear()
  }, [props.messages, pendingSince])
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  return { begin, clear }
}
