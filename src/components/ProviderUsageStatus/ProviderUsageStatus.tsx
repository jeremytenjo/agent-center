import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { SettingsIcon } from 'lucide-react'

import type { ProviderUsage } from '../../core/agents/providerUsage/providerUsage'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../schemas/agentModel.schema'
import { apiGet } from '../../utils/api'
import { agentCenterSettingsLink } from '../../lib/agentFeatureUrl'
import { ProviderLogo } from '../ProviderLogo/ProviderLogo'
import {
  effectiveUsageWindows,
  formatProviderUsage,
  hasConfiguredProvider,
  selectUsageProviders,
} from './utils/providerUsageDisplay'

function ProviderStatus(props: { model: AgentModelSummary }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const supported =
    (props.model.provider === 'deepseek' && props.model.auth.type === 'api-key') ||
    (props.model.provider === 'openai' &&
      props.model.runtime === 'codex' &&
      props.model.auth.type === 'cli') ||
    props.model.runtime === 'claude'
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
        ? formatProviderUsage({ usage: data.usage, now }).text
        : isLoading
          ? 'Loading…'
          : 'Usage unavailable'
  // An exhausted weekly limit already names its reset in the label.
  const resetDetails =
    data?.usage.kind === 'limits' &&
    !effectiveUsageWindows({ windows: data.usage.windows }).weeklyExhausted
      ? data.usage.windows
          .filter((window) => window.resetsAt && window.minutes !== 10080)
          .map(
            (window) =>
              `${window.minutes} min resets ${new Date(window.resetsAt! * 1000).toLocaleString()}`,
          )
          .join(' · ')
      : ''
  const settings = agentCenterSettingsLink()
  const description = `${props.model.providerName}: ${details}${resetDetails ? ` · ${resetDetails}` : ''}`
  return (
    <a
      href={settings.href}
      target={settings.target}
      rel={settings.target ? 'noreferrer' : undefined}
      title={`${description} · Open provider settings`}
      aria-label={`Open AI provider settings. ${description}`}
      className='inline-flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground tabular-nums transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [app-region:no-drag]'
    >
      <ProviderLogo
        provider={props.model.provider}
        className='size-3.5 text-foreground'
      />
      <span className='truncate'>{details}</span>
    </a>
  )
}

function ConfigureProviders() {
  const settings = agentCenterSettingsLink()
  return (
    <a
      href={settings.href}
      target={settings.target}
      rel={settings.target ? 'noreferrer' : undefined}
      title='Configure an AI provider to use Agent Center'
      aria-label='Configure AI providers'
      className='inline-flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [app-region:no-drag]'
    >
      <SettingsIcon aria-hidden='true' className='size-3.5' />
      Configure AI providers
    </a>
  )
}

export function ProviderUsageStatus() {
  const { data } = useSWR<AgentModelSettingsView>(
    '/api/agent-models',
    (path: string) => apiGet({ path }),
    { refreshInterval: 30_000, revalidateOnFocus: true, shouldRetryOnError: false },
  )
  if (!data) return null
  if (!hasConfiguredProvider({ settings: data }).configured) return <ConfigureProviders />
  const providers = selectUsageProviders({ settings: data }).models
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
