import useSWR from 'swr'
import { SettingsIcon } from 'lucide-react'

import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '@agent-center/schemas/agentModel.schema'
import { apiGet } from '@agent-center/utils/api/api/api'
import { agentCenterSettingsLink } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { useNow } from '@agent-center/utils/lib/useNow/useNow'
import { useProviderUsage } from '../../lib/useProviderUsage/useProviderUsage'
import { ProviderLogo } from '../ProviderLogo/ProviderLogo'
import {
  formatProviderUsage,
  hasConfiguredProvider,
  selectUsageProviders,
} from './utils/providerUsageDisplay'

function ProviderStatus(props: { model: AgentModelSummary }) {
  const { now } = useNow()
  const {
    usage: providerUsage,
    error,
    isLoading,
    supported,
  } = useProviderUsage({
    model: props.model,
  })
  const usage = providerUsage
    ? formatProviderUsage({ usage: providerUsage, now })
    : undefined
  const details = !supported
    ? 'Usage unavailable'
    : error
      ? 'Usage unavailable'
      : (usage?.text ?? (isLoading ? 'Loading…' : 'Usage unavailable'))
  const settings = agentCenterSettingsLink()
  const description = `${props.model.providerName}: ${usage?.detail ?? details}`
  return (
    <a
      href={settings.href}
      target={settings.target}
      rel={settings.target ? 'noreferrer' : undefined}
      title={`${description} · Open provider settings`}
      aria-label={`Open AI provider settings. ${description}`}
      className='inline-flex shrink-0 items-center gap-1.5 max-lg:[&>span]:hidden rounded-md px-1.5 py-0.5 text-xs text-muted-foreground tabular-nums whitespace-nowrap transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [app-region:no-drag]'
    >
      <ProviderLogo
        provider={props.model.provider}
        className='size-3.5 shrink-0 text-foreground'
      />
      <span>{details}</span>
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
      className='hidden md:inline-flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [app-region:no-drag]'
    >
      <SettingsIcon aria-hidden='true' className='size-3.5' />
      <span className='max-lg:sr-only'>Configure AI providers</span>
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
      className='hidden shrink-0 items-center gap-1 md:flex lg:gap-2 [app-region:no-drag]'
    >
      {providers.map((model) => (
        <ProviderStatus key={model.providerName} model={model} />
      ))}
    </div>
  )
}
