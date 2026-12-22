import { useEffect, useState } from 'react'
import { useHostCapability } from '@agent-center/utils/host/host/hostCapabilities'

import { apiGet } from '@agent-center/utils/api/api/api'

type IdentityResponse = {
  identity: {
    handle: string | null
  }
}

export function useReviewerIdentity(): { reviewer: string } {
  const [reviewer, setReviewer] = useState('')
  // The reviewer's Git identity names an approver; only hosts that approve need it.
  const approvals = useHostCapability('featureApprovals')

  useEffect(() => {
    if (!approvals) return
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
  }, [approvals])

  return { reviewer }
}
