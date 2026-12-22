import useSWR, { mutate } from 'swr'

import type { ProviderUsage } from '../../../../core/agents/providerUsage/providerUsage'
import type { AgentModelSummary } from '../../../../schemas/agentModel.schema'
import { apiGet } from '../../../../utils/api/api/api'

export function providerUsageSupported(props: { model: AgentModelSummary }): {
  supported: boolean
} {
  return {
    supported:
      (props.model.provider === 'deepseek' && props.model.auth.type === 'api-key') ||
      (props.model.provider === 'openai' &&
        props.model.runtime === 'codex' &&
        props.model.auth.type === 'cli') ||
      props.model.runtime === 'claude' ||
      props.model.runtime === 'antigravity',
  }
}

export function providerUsageKey(props: { modelId: string }): { key: string } {
  return { key: `/api/agent-models/usage?modelId=${encodeURIComponent(props.modelId)}` }
}

/**
 * Revalidate every provider usage balance through the shared SWR cache. Used
 * after a key or account changes, so the title bar and provider cards refresh.
 */
export function revalidateProviderUsage(): void {
  void mutate(
    (key) => typeof key === 'string' && key.startsWith('/api/agent-models/usage'),
  )
}

/**
 * Provider usage limits and balances, cached by model id so the title bar and
 * the AI providers page share one request per provider.
 */
export function useProviderUsage(props: { model: AgentModelSummary }): {
  usage: ProviderUsage | undefined
  error: unknown
  isLoading: boolean
  supported: boolean
  refresh: () => void
} {
  const { supported } = providerUsageSupported({ model: props.model })
  const {
    data,
    error,
    isLoading,
    mutate: refresh,
  } = useSWR<{ usage: ProviderUsage }>(
    supported ? providerUsageKey({ modelId: props.model.id }).key : null,
    (path: string) => apiGet({ path }),
    { refreshInterval: 60_000, revalidateOnFocus: true, shouldRetryOnError: false },
  )
  return {
    usage: data?.usage,
    error,
    isLoading,
    supported,
    refresh: () => void refresh(),
  }
}
