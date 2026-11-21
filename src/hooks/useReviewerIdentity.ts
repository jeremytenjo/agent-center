import { useEffect, useState } from 'react'

import { apiGet } from '../utils/api'

type IdentityResponse = {
  identity: {
    handle: string | null
  }
}

export function useReviewerIdentity(): { reviewer: string } {
  const [reviewer, setReviewer] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    apiGet<IdentityResponse>({ path: '/api/identity', signal: controller.signal })
      .then((result) => {
        if (!active || !result.identity.handle) return
        setReviewer(result.identity.handle)
      })
      .catch(() => {
        // An empty default is fine when git identity is unavailable.
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [])

  return { reviewer }
}
