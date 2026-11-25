import type { AgentModelSettings, AgentModelSummary } from '../schemas/agentModel.schema'

export const knownModelEfforts: Record<string, string[]> = {
  'deepseek-flash': ['low', 'high', 'max'],
}

const claudeEfforts = ['low', 'medium', 'high', 'xhigh', 'max']

/** Claude models run through the Claude Code CLI and its own sign-in. */
export const claudeModels: AgentModelSettings['models'] = [
  {
    id: 'claude-opus-5-5',
    label: 'Claude Opus 5.5',
    shortName: 'Opus',
    description: 'Most capable Claude model for complex agent work.',
    provider: 'anthropic',
    providerName: 'Claude',
    model: 'claude-opus-5-5',
    runtime: 'claude',
    auth: { type: 'cli' },
    command: null,
    apiKey: null,
    efforts: claudeEfforts,
    defaultEffort: 'high',
    enabled: true,
  },
  {
    id: 'claude-sonnet-5-5',
    label: 'Claude Sonnet 5.5',
    shortName: 'Sonnet',
    description: 'Fast, strong coding model for everyday agent work.',
    provider: 'anthropic',
    providerName: 'Claude',
    model: 'claude-sonnet-5-5',
    runtime: 'claude',
    auth: { type: 'cli' },
    command: null,
    apiKey: null,
    efforts: claudeEfforts,
    defaultEffort: 'medium',
    enabled: true,
  },
  {
    id: 'claude-haiku-5-5',
    label: 'Claude Haiku 5.5',
    shortName: 'Haiku',
    description: 'Fastest Claude model for quick tasks.',
    provider: 'anthropic',
    providerName: 'Claude',
    model: 'claude-haiku-5-5',
    runtime: 'claude',
    auth: { type: 'cli' },
    command: null,
    apiKey: null,
    efforts: claudeEfforts,
    defaultEffort: 'low',
    enabled: true,
  },
]

export const defaultAgentModelSettings: AgentModelSettings = {
  schemaVersion: 1,
  codexAccountId: null,
  configuredProviders: [],
  defaultModelId: 'gpt-6.1-terra',
  defaultEffort: 'medium',
  commitMessageModelId: 'gpt-6.1-terra',
  commitMessageEffort: 'low',
  providerDefaults: {
    OpenAI: 'gpt-6.1-terra',
    DeepSeek: 'deepseek-flash',
    Claude: 'claude-opus-5-5',
  },
  typeDefaults: {},
  models: [
    {
      id: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
      shortName: 'Terra',
      description: 'Frontier reasoning for demanding agent work.',
      provider: 'openai',
      providerName: 'OpenAI',
      model: 'gpt-6.1-terra',
      runtime: 'codex',
      auth: { type: 'cli' },
      command: null,
      apiKey: null,
      efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
      defaultEffort: 'low',
      enabled: true,
    },
    {
      id: 'gpt-5.6-luna',
      label: 'GPT-5.6 Luna',
      shortName: 'Luna',
      description: 'Fast and efficient for everyday tasks.',
      provider: 'openai',
      providerName: 'OpenAI',
      model: 'gpt-5.6-luna',
      runtime: 'codex',
      auth: { type: 'cli' },
      command: null,
      apiKey: null,
      efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
      defaultEffort: 'low',
      enabled: true,
    },
    {
      id: 'deepseek-flash',
      label: 'DeepSeek-V4.1 Flash',
      shortName: 'Flash',
      description: 'High-volume agent work on the DeepSeek harness.',
      provider: 'deepseek',
      providerName: 'DeepSeek',
      model: 'deepseek-flash',
      runtime: 'dsh',
      auth: { type: 'api-key', envKey: 'DEEPSEEK_API_KEY' },
      command: null,
      apiKey: null,
      efforts: ['low', 'high', 'max'],
      defaultEffort: 'high',
      enabled: true,
    },
    ...claudeModels,
  ],
}

export function agentModelShortName(props: { label: string }): string {
  const words = props.label.trim().split(/\s+/).filter(Boolean)
  return (words.at(-1) ?? 'Model').slice(0, 16)
}

export function groupAgentModels(props: { models: AgentModelSummary[] }): {
  provider: AgentModelSummary['provider']
  label: string
  models: AgentModelSummary[]
}[] {
  const groups = new Map<
    string,
    {
      provider: AgentModelSummary['provider']
      label: string
      models: AgentModelSummary[]
    }
  >()
  props.models.forEach((model) => {
    const group = groups.get(model.providerName)
    if (group) group.models.push(model)
    else
      groups.set(model.providerName, {
        provider: model.provider,
        label: model.providerName,
        models: [model],
      })
  })
  return [...groups.values()]
}

export function findAgentModel(props: {
  models: AgentModelSummary[]
  id: string | undefined
}): AgentModelSummary | undefined {
  return props.models.find((model) => model.id === props.id)
}

export function resolveAgentModel(props: {
  models: AgentModelSummary[]
  defaultModelId: string
  id?: string
}): AgentModelSummary | undefined {
  const enabled = props.models.filter((model) => model.enabled)
  return (
    enabled.find((model) => model.id === props.id) ??
    enabled.find((model) => model.id === props.defaultModelId) ??
    enabled[0]
  )
}
