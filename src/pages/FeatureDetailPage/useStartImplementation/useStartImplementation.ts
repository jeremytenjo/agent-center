import { useState } from 'react'

import { writeAgentCenterParams } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { apiPost } from '@agent-center/utils/api/api/api'

/**
 * Starts a feature's implementation agent and opens it. The error stays set
 * when the server could not start the run, so the page can show why.
 */
export function useStartImplementation(props: { featureId: string }) {
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const start = async (onStarted: () => void): Promise<void> => {
    setStarting(true)
    setError(null)
    try {
      const result = await apiPost<{ agentId: string; started: boolean; error?: string }>(
        {
          path: `/api/features/${encodeURIComponent(props.featureId)}/start-implementation`,
          body: {},
        },
      )
      writeAgentCenterParams(
        { featureId: props.featureId, agentId: result.agentId },
        { replace: true },
      )
      window.dispatchEvent(new HashChangeEvent('hashchange'))
      onStarted()
      if (result.error) setError(result.error)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setStarting(false)
    }
  }

  return { start, starting, error }
}
