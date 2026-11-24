import useSWR from 'swr'

import type { ProviderUsage } from '../../core/agents/providerUsage/providerUsage'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../schemas/agentModel.schema'
import { apiGet } from '../../utils/api'
import { ProviderLogo } from '../ProviderLogo/ProviderLogo'
import { formatProviderUsage, selectUsageProviders } from './utils/providerUsageDisplay'

function ProviderStatus(props: { model: AgentModelSummary }) {
  const supported =
    (props.model.provider === 'deepseek' && props.model.auth.type === 'api-key') ||
    (props.model.provider === 'openai' &&
      props.model.runtime === 'codex' &&
      props.model.auth.type === 'cli')
  const { data, error, isLoading } = useSWR<{ usage: ProviderUsage }>(
    supported
      ? `/api/agent-models/usage?modelId=${encodeURIComponent(props.model.id)}`
      : null,
    (path: string) => apiGet({ path }),
    { refreshInterval: 60_000, revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const details = !supported
    ? 'Usage unavailable'
    : error
      ? 'Usage unavailable'
      : data?.usage
        ? formatProviderUsage({ usage: data.usage }).text
        : isLoading
          ? 'Loading…'
          : 'Usage unavailable'
  const resetDetails =
    data?.usage.kind === 'limits'
      ? data.usage.windows
          .filter((window) => window.resetsAt && window.minutes !== 10080)
          .map(
            (window) =>
              `${window.minutes} min resets ${new Date(window.resetsAt! * 1000).toLocaleString()}`,
          )
          .join(' · ')
      : ''
  return (
    <span
      className='inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums'
      title={`${props.model.providerName}: ${details}${resetDetails ? ` · ${resetDetails}` : ''}`}
      aria-label={`${props.model.providerName}: ${details}${resetDetails ? ` · ${resetDetails}` : ''}`}
    >
      <ProviderLogo provider={props.model.provider} className='size-3.5 text-foreground' />
      <span className='truncate'>{details}</span>
    </span>
  )
}

export function ProviderUsageStatus() {
  const { data } = useSWR<AgentModelSettingsView>(
    '/api/agent-models',
    (path: string) => apiGet({ path }),
    { refreshInterval: 30_000, revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const providers = data ? selectUsageProviders({ settings: data }).models : []
  if (!providers.length) return null
  return (
    <div
      role='group'
      aria-label='AI provider usage'
      className='flex min-w-0 items-center gap-3 overflow-hidden [app-region:no-drag]'
    >
      {providers.map((model) => (
        <ProviderStatus key={model.providerName} model={model} />
      ))}
    </div>
  )
}
