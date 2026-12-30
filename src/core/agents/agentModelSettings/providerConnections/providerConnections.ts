import {
  type AgentModelConfig,
  type AgentModelSettingsView,
  agentModelConfigSchema,
} from '../../../../schemas/agentModel.schema'
import {
  readAgentModelSettings,
  normalizeSettings,
  writeAgentModelSettings,
  settingsView,
  configFile,
  listAgentModelSettings,
} from '../agentModelSettingsStore/agentModelSettingsStore'
import { addConfiguredProvider } from '../utils/addConfiguredProvider/addConfiguredProvider'
import {
  resolveProviderRoot,
  globalProviderRoot,
  writeProviderSource,
} from '../../providerSource/providerSource'
import { resolve, join } from 'node:path'
import { rmSync } from 'node:fs'
import { listCodexAccounts } from '../../codexAccounts/codexAccounts'
import {
  claudeModels,
  agentModelShortName,
  defaultAgentModelSettings,
} from '../../../../modules/providers/core/agentModels/agentModels'
import {
  withClaudeAccount,
  antigravityCommand,
  isCommandAvailable,
} from '../agentModelConnection/agentModelConnection'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import {
  startAntigravity,
  antigravitySessionModels,
} from '../../startAntigravity/startAntigravity'
import { uniqueId, slugify } from '../utils/modelIds/modelIds'

export async function updateProviderConnection(props: {
  root: string
  providerName: string
  runtime: AgentModelConfig['runtime']
  auth: AgentModelConfig['auth']
  command: string | null
  apiKey?: string
  clearApiKey?: boolean
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  if (!settings.models.some((model) => model.providerName === props.providerName))
    throw new Error('The selected provider no longer exists.')
  const models = settings.models.map((model) => {
    if (model.providerName !== props.providerName) return model
    const apiKey =
      props.auth.type === 'api-key'
        ? props.clearApiKey
          ? null
          : props.apiKey?.trim() || model.apiKey
        : null
    return agentModelConfigSchema.parse({
      ...model,
      runtime: props.runtime,
      auth: props.auth,
      command: props.command?.trim() || null,
      apiKey,
    })
  })
  const next = normalizeSettings({ settings: { ...settings, models } })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setProviderApiKey(props: {
  root: string
  providerName: string
  apiKey: string
}): Promise<AgentModelSettingsView> {
  const providerName = props.providerName.trim()
  const apiKey = props.apiKey.trim()
  if (!providerName) throw new Error('Choose a provider.')
  if (!apiKey) throw new Error('Enter an API key.')
  const { settings } = await readAgentModelSettings({ root: props.root })
  const hasProvider = settings.models.some((model) => model.providerName === providerName)
  // A removed provider has no models left; reconnecting it starts from its
  // built-in API-key models, as a fresh install does.
  const builtIn = hasProvider
    ? []
    : defaultAgentModelSettings.models.filter(
        (model) => model.providerName === providerName && model.auth.type === 'api-key',
      )
  const targets = settings.models.filter(
    (model) => model.providerName === providerName && model.auth.type === 'api-key',
  )
  if (targets.length === 0 && builtIn.length === 0)
    throw new Error('This provider does not use an API key.')
  const targetIds = new Set(targets.map((model) => model.id))
  const models = settings.models.map((model) =>
    targetIds.has(model.id) ? { ...model, apiKey } : model,
  )
  builtIn.forEach((model) => {
    models.push({
      ...model,
      id: uniqueId({ models, candidate: model.id }),
      apiKey,
    })
  })
  const next = normalizeSettings({
    settings: addConfiguredProvider({
      settings: {
        ...settings,
        models,
      },
      providerName,
    }),
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function deleteAgentProvider(props: {
  root: string
  providerName: string
}): Promise<AgentModelSettingsView> {
  const providerName = props.providerName.trim()
  if (!providerName) throw new Error('Choose a provider to remove.')
  const { settings } = await readAgentModelSettings({ root: props.root })
  const targets = settings.models.filter((model) => model.providerName === providerName)
  if (targets.length === 0) throw new Error('This provider no longer exists.')
  const models = settings.models.filter((model) => model.providerName !== providerName)
  // Built-in models of providers the project never added do not count as a
  // remaining provider.
  const configured = settings.configuredProviders ?? []
  const remaining = models.filter(
    (model) => configured.length === 0 || configured.includes(model.providerName),
  )
  if (remaining.length === 0) return removeLastProvider({ root: props.root })
  const next = normalizeSettings({
    settings: {
      ...settings,
      models,
      // normalizeSettings drops removed provider defaults, type defaults, and
      // reassigns the global model when it belonged to this provider.
      configuredProviders: (settings.configuredProviders ?? []).filter(
        (candidate) => candidate !== providerName,
      ),
    },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

/**
 * Removing the last provider clears the account owner's provider settings and
 * saved keys. A project with its own accounts then falls back to the Agent
 * Center accounts; global or shared accounts are only cleared where they live.
 */
async function removeLastProvider(props: {
  root: string
}): Promise<AgentModelSettingsView> {
  const { providerRoot } = resolveProviderRoot({ root: props.root })
  if (providerRoot !== resolve(props.root))
    throw new Error(
      providerRoot === globalProviderRoot().root
        ? 'This is the last Agent Center provider. Remove it from Agent Center settings, or switch this project to its own accounts.'
        : 'This is the last provider of the project this one shares. Remove it from that project, or switch this project to its own accounts.',
    )
  rmSync(configFile(props), { force: true })
  const global = globalProviderRoot().root
  if (global && global !== resolve(props.root))
    await writeProviderSource({ root: props.root, source: { type: 'global' } })
  return listAgentModelSettings({ root: props.root })
}

export async function setCodexAccountId(props: {
  root: string
  accountId: string | null
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  if (props.accountId) {
    const { accounts } = await listCodexAccounts({
      root: resolveProviderRoot({ root: props.root }).providerRoot,
    })
    if (!accounts.some((account) => account.id === props.accountId))
      throw new Error('Choose an existing Codex account.')
  }
  await writeAgentModelSettings({
    root: props.root,
    settings: { ...settings, codexAccountId: props.accountId },
  })
  return listAgentModelSettings({ root: props.root })
}

/**
 * Connect Claude for the project: record which Claude Code sign-in to use, add
 * the Claude models older settings files do not have yet, mark the provider
 * configured, and make Claude the project default.
 */
export async function connectClaudeProvider(props: {
  root: string
  account: 'machine' | 'project'
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const missing = claudeModels.filter(
    (model) => !settings.models.some((existing) => existing.id === model.id),
  )
  const models = [
    ...settings.models.map((model) =>
      model.runtime === 'claude' ? { ...model, enabled: true } : model,
    ),
    ...missing,
  ]
  const preferred =
    models.find(
      (model) =>
        model.runtime === 'claude' && model.id === settings.providerDefaults.Claude,
    ) ?? models.find((model) => model.runtime === 'claude')!
  const next = normalizeSettings({
    settings: addConfiguredProvider({
      settings: {
        ...settings,
        claudeAccount: props.account,
        models,
        providerDefaults: { ...settings.providerDefaults, Claude: preferred.id },
        defaultModelId: preferred.id,
        defaultEffort: preferred.defaultEffort ?? settings.defaultEffort,
      },
      providerName: 'Claude',
    }),
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({
    settings: {
      ...next,
      models: await withClaudeAccount({
        root: props.root,
        settings: next,
        models: next.models,
      }),
    },
  })
}

export async function discoverAntigravityModels(props: { override?: string | null }) {
  const { command } = antigravityCommand(props)
  if (!isCommandAvailable({ command }))
    throw new Error('Install the Antigravity CLI and make agy available on your PATH.')
  const cwd = await mkdtemp(join(tmpdir(), 'ac-antigravity-connect-'))
  const client = startAntigravity({ command, cwd })
  try {
    const { session } = await client.openSession({})
    return antigravitySessionModels({ session })
  } finally {
    await client.close()
    await rm(cwd, { recursive: true, force: true })
  }
}

export async function connectAntigravityProvider(props: {
  root: string
}): Promise<AgentModelSettingsView> {
  const current = await readAgentModelSettings({ root: props.root })
  const providerName = 'Antigravity'
  const override = current.settings.models.find(
    (model) =>
      model.runtime === 'antigravity' &&
      model.providerName === providerName &&
      model.command,
  )?.command
  const catalog = await discoverAntigravityModels({ override })
  if (!catalog.models.length)
    throw new Error('Antigravity returned an empty model catalog.')
  const { settings } = await readAgentModelSettings({ root: props.root })
  const existingModels = settings.models.filter(
    (model) => model.runtime === 'antigravity' && model.providerName === providerName,
  )
  const models = [...settings.models]
  const discovered = catalog.models.map((item) => {
    const existing = existingModels.find((model) => model.model === item.id)
    const id =
      existing?.id ??
      uniqueId({
        models,
        candidate: `agy-${slugify({ value: item.id })}`,
      })
    const defaultEffort = item.efforts.includes(existing?.defaultEffort ?? '')
      ? existing?.defaultEffort
      : (item.efforts.find((effort) => effort === 'high') ?? item.efforts[0])
    const model = agentModelConfigSchema.parse({
      id,
      label: existing?.label ?? item.label.slice(0, 80),
      shortName: existing?.shortName ?? agentModelShortName({ label: item.label }),
      description: existing?.description ?? '',
      provider: 'google',
      providerName,
      model: item.id,
      runtime: 'antigravity',
      auth: { type: 'cli' },
      command: existing?.command ?? override ?? null,
      apiKey: null,
      efforts: item.efforts,
      defaultEffort,
      enabled: existing?.enabled ?? true,
    })
    const index = models.findIndex((candidate) => candidate.id === id)
    if (index >= 0) models[index] = model
    else models.push(model)
    return model
  })
  const preferred =
    discovered.find(
      (model) => model.id === settings.providerDefaults[providerName] && model.enabled,
    ) ??
    discovered.find((model) => model.model === catalog.defaultModel && model.enabled) ??
    discovered.find((model) => model.enabled) ??
    discovered[0]
  models[models.findIndex((model) => model.id === preferred.id)] = {
    ...preferred,
    enabled: true,
  }
  const next = addConfiguredProvider({
    settings: {
      ...settings,
      models,
      defaultModelId: preferred.id,
      defaultEffort: preferred.defaultEffort ?? 'default',
      providerDefaults: { ...settings.providerDefaults, [providerName]: preferred.id },
    },
    providerName,
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return listAgentModelSettings({ root: props.root })
}
