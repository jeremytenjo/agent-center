import { useRef, useState } from 'react'

import {
  type PendingSettleMap,
  withPendingSettle,
  withoutPendingSettle,
} from '../../utils/optimisticSettle/optimisticSettle'

/**
 * Tracks in-flight settle and un-settle mutations so list items move
 * immediately and automatically revert if the server request fails.
 */
export function useOptimisticSettle() {
  const inFlight = useRef(new Set<string>())
  const [pending, setPending] = useState<PendingSettleMap>(() => new Map())

  const run = async (props: {
    key: string
    settled: boolean
    request: () => Promise<{ ok: boolean }>
    onStart?: () => void
    onFailure?: () => void
  }): Promise<{ ok: boolean }> => {
    if (inFlight.current.has(props.key)) return { ok: false }
    inFlight.current.add(props.key)
    const archivedAt = props.settled ? null : new Date().toISOString()
    setPending(
      (previous) =>
        withPendingSettle({ pending: previous, key: props.key, archivedAt }).pending,
    )
    props.onStart?.()
    try {
      const result = await props.request()
      if (!result.ok) props.onFailure?.()
      return result
    } finally {
      inFlight.current.delete(props.key)
      setPending(
        (previous) => withoutPendingSettle({ pending: previous, key: props.key }).pending,
      )
    }
  }

  return { pending, run }
}
