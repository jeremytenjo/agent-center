import type { AgentModelSummary } from '../../schemas/agentModel.schema'
import { groupAgentModels } from '../../lib/agentModels'

export const effortDisplay = (value: string): string =>
  value === 'xhigh'
    ? 'XHigh'
    : value === 'minimal'
      ? 'Minimal'
      : value.charAt(0).toUpperCase() + value.slice(1)

export type Provider = AgentModelSummary['provider']
export type Runtime = AgentModelSummary['runtime']
export type AuthType = 'cli' | 'api-key'
export type DiscoveredModel = {
  id: string
  name: string
  description?: string
  efforts?: string[]
  defaultEffort?: string
}
export type AvailableModelsResponse = {
  providers: Record<string, DiscoveredModel[]>
  errors: Record<string, string>
}
export type ProviderRow = {
  key: string
  id: string
  name: string
  description?: string
  configured?: AgentModelSummary
}

export type ModelForm = {
  label: string
  description: string
  provider: Provider
  providerName: string
  model: string
  runtime: Runtime
  authType: AuthType
  envKey: string
  apiKey: string
  clearApiKey: boolean
  command: string
  enabled: boolean
}

export const providerPresets: Record<
  Provider,
  { providerName: string; runtime: Runtime }
> = {
  openai: { providerName: 'OpenAI', runtime: 'codex' },
  deepseek: { providerName: 'DeepSeek', runtime: 'dsh' },
  anthropic: { providerName: 'Claude', runtime: 'claude' },
  google: { providerName: 'Antigravity', runtime: 'antigravity' },
  custom: { providerName: '', runtime: 'codex' },
}

export const emptyForm = (): ModelForm => ({
  label: '',
  description: '',
  provider: 'openai',
  providerName: 'OpenAI',
  model: '',
  runtime: 'codex',
  authType: 'cli',
  envKey: 'OPENAI_API_KEY',
  apiKey: '',
  clearApiKey: false,
  command: '',
  enabled: true,
})

export const formForModel = (model: AgentModelSummary): ModelForm => ({
  label: model.label,
  description: model.description,
  provider: model.provider,
  providerName: model.providerName,
  model: model.model,
  runtime: model.runtime,
  authType: model.auth.type,
  envKey:
    model.auth.type === 'api-key'
      ? model.auth.envKey
      : model.runtime === 'dsh'
        ? 'DEEPSEEK_API_KEY'
        : 'OPENAI_API_KEY',
  apiKey: '',
  clearApiKey: false,
  command: model.command ?? '',
  enabled: model.enabled,
})

export type ModelGroup = ReturnType<typeof groupAgentModels>[number]
