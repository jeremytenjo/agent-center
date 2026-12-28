import {
  agentModelShortName,
  defaultAgentModelSettings,
} from '../../../modules/providers/core/agentModels/agentModels'
import { addConfiguredProvider } from './utils/addConfiguredProvider/addConfiguredProvider'
import {
  agentModelConfigSchema,
  agentModelInputSchema,
  type AgentModelSettingsView,
} from '../../../schemas/agentModel.schema'
import { resolveCodexCommand } from '../codexAccounts/codexCommand'
import {
  readAgentModelSettings,
  normalizeSettings,
  writeAgentModelSettings,
  settingsView,
} from './agentModelSettingsStore/agentModelSettingsStore'
import { uniqueId, slugify } from './utils/modelIds/modelIds'
export {
  setPlanningModel,
  setPlanningEffort,
  resolveAgentTypeModelDefault,
  listAgentTypeStartDefaults,
  setAgentTypeDefault,
  clearAgentTypeDefault,
  setCommitMessageModel,
  setCommitMessageEffort,
  setGuideModel,
  setGuideEffort,
  setDefaultAgentEffort,
  setDefaultAgentModel,
  applyDefaultModelEverywhere,
} from './agentModelDefaults/agentModelDefaults'
export {
  updateProviderConnection,
  setProviderApiKey,
  deleteAgentProvider,
  setCodexAccountId,
  connectClaudeProvider,
  discoverAntigravityModels,
  connectAntigravityProvider,
} from './providerConnections/providerConnections'
export {
  readAgentModelSettings,
  writeAgentModelSettings,
  listProjectDefaultOverrides,
  resetProjectDefaults,
  changeProviderSource,
  listAgentModelSettings,
  resolveAgentModelConfig,
  connectedModelChoice,
} from './agentModelSettingsStore/agentModelSettingsStore'
export {
  resolveDshCommand,
  resolveDshHome,
  isCommandAvailable,
  agentModelCommand,
  summarizeAgentModel,
  agentModelRuntimeError,
  createAgentModelConnection,
} from './agentModelConnection/agentModelConnection'
export type { AgentModelConnection } from './agentModelConnection/agentModelConnection'

export { resolveCodexCommand }

export async function createAgentModel(props: {
  root: string
  input: unknown
}): Promise<AgentModelSettingsView> {
  const input = agentModelInputSchema.parse(props.input)
  const { settings } = await readAgentModelSettings({ root: props.root })
  const id = uniqueId({
    models: settings.models,
    candidate: input.id ?? slugify({ value: input.label }),
  })
  const model = agentModelConfigSchema.parse({
    id,
    label: input.label,
    shortName: agentModelShortName({ label: input.label }),
    description: input.description ?? '',
    provider: input.provider,
    providerName: input.providerName,
    model: input.model,
    runtime: input.runtime,
    auth: input.auth,
    command: input.command?.trim() || null,
    apiKey: input.auth.type === 'api-key' ? input.apiKey?.trim() || null : null,
    efforts: input.efforts,
    defaultEffort: input.defaultEffort,
    enabled: input.enabled ?? true,
  })
  const base = { ...settings, models: [...settings.models, model] }
  const next = normalizeSettings({
    settings: model.enabled
      ? addConfiguredProvider({ settings: base, providerName: model.providerName })
      : base,
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function updateAgentModel(props: {
  root: string
  id: string
  input: unknown
}): Promise<AgentModelSettingsView> {
  const input = agentModelInputSchema.parse(props.input)
  const { settings } = await readAgentModelSettings({ root: props.root })
  const existing = settings.models.find((model) => model.id === props.id)
  if (!existing) throw new Error('The selected model no longer exists.')
  const apiKey =
    input.auth.type === 'api-key'
      ? input.clearApiKey
        ? null
        : input.apiKey?.trim() || existing.apiKey
      : null
  const model = agentModelConfigSchema.parse({
    ...existing,
    label: input.label,
    shortName: agentModelShortName({ label: input.label }),
    description: input.description ?? existing.description,
    provider: input.provider,
    providerName: input.providerName,
    model: input.model,
    runtime: input.runtime,
    auth: input.auth,
    command:
      input.command === undefined ? existing.command : input.command?.trim() || null,
    apiKey,
    efforts: input.efforts ?? existing.efforts,
    defaultEffort: input.defaultEffort ?? existing.defaultEffort,
    enabled: input.enabled ?? existing.enabled,
  })
  const base = {
    ...settings,
    models: settings.models.map((candidate) =>
      candidate.id === props.id ? model : candidate,
    ),
  }
  const next = normalizeSettings({
    settings: model.enabled
      ? addConfiguredProvider({ settings: base, providerName: model.providerName })
      : base,
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function deleteAgentModel(props: {
  root: string
  id: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  if (settings.models.length <= 1) throw new Error('Keep at least one model.')
  const models = settings.models.filter((model) => model.id !== props.id)
  if (models.length === settings.models.length)
    throw new Error('The selected model no longer exists.')
  const next = normalizeSettings({
    settings: {
      ...settings,
      models,
      defaultModelId:
        settings.defaultModelId === props.id
          ? (models.find((model) => model.enabled)?.id ?? models[0].id)
          : settings.defaultModelId,
    },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setAgentModelDefaultEffort(props: {
  root: string
  id: string
  effort: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find((candidate) => candidate.id === props.id)
  if (!model) throw new Error('The selected model no longer exists.')
  const efforts = model.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  if (!efforts.includes(props.effort))
    throw new Error(`This model supports ${efforts.join(', ')} effort.`)
  const next = normalizeSettings({
    settings: {
      ...settings,
      models: settings.models.map((candidate) =>
        candidate.id === props.id
          ? { ...candidate, defaultEffort: props.effort }
          : candidate,
      ),
    },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function reorderProviderModels(props: {
  root: string
  providerName: string
  modelIds: string[]
}): Promise<AgentModelSettingsView> {
  const { settings: stored } = await readAgentModelSettings({ root: props.root })
  const settings = normalizeSettings({ settings: stored })
  const providerModels = settings.models.filter(
    (model) => model.providerName === props.providerName,
  )
  const byId = new Map(providerModels.map((model) => [model.id, model]))
  if (
    providerModels.length === 0 ||
    props.modelIds.length !== providerModels.length ||
    new Set(props.modelIds).size !== providerModels.length ||
    props.modelIds.some((id) => !byId.has(id))
  )
    throw new Error('The provider model list changed. Reload and try again.')
  const defaultId = settings.providerDefaults[props.providerName]
  if (defaultId && props.modelIds[0] !== defaultId)
    throw new Error('The provider default model must stay first.')
  let index = 0
  const next = {
    ...settings,
    models: settings.models.map((model) =>
      model.providerName === props.providerName
        ? byId.get(props.modelIds[index++])!
        : model,
    ),
  }
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setProviderDefaultAgentModel(props: {
  root: string
  id: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find((candidate) => candidate.id === props.id)
  if (!model) throw new Error('The selected model no longer exists.')
  const next = normalizeSettings({
    settings: addConfiguredProvider({
      settings: {
        ...settings,
        models: settings.models.map((candidate) =>
          candidate.id === props.id ? { ...candidate, enabled: true } : candidate,
        ),
        providerDefaults: {
          ...settings.providerDefaults,
          [model.providerName]: model.id,
        },
      },
      providerName: model.providerName,
    }),
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function importProviderModel(props: {
  root: string
  providerName: string
  modelId: string
  label: string
  description?: string
  efforts?: string[]
  defaultEffort?: string
  makeDefault?: boolean
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const source =
    settings.models.find(
      (model) =>
        model.providerName === props.providerName &&
        model.id === settings.providerDefaults[props.providerName],
    ) ??
    settings.models.find(
      (model) => model.providerName === props.providerName && model.enabled,
    ) ??
    settings.models.find((model) => model.providerName === props.providerName) ??
    // A removed provider has no models left; reconnecting it starts from the
    // built-in template, as a fresh install does.
    defaultAgentModelSettings.models.find(
      (model) => model.providerName === props.providerName,
    )
  if (!source) throw new Error('Configure a model for this provider first.')
  const existing = settings.models.find(
    (model) =>
      model.providerName === props.providerName &&
      (model.model === props.modelId || model.id === props.modelId),
  )
  if (existing) {
    const next = normalizeSettings({
      settings: addConfiguredProvider({
        settings: {
          ...settings,
          models: settings.models.map((model) =>
            model.id === existing.id ? { ...model, enabled: true } : model,
          ),
          ...(props.makeDefault
            ? {
                providerDefaults: {
                  ...settings.providerDefaults,
                  [source.providerName]: existing.id,
                },
              }
            : {}),
        },
        providerName: existing.providerName,
      }),
    })
    await writeAgentModelSettings({ root: props.root, settings: next })
    return settingsView({ settings: next })
  }
  const id = uniqueId({
    models: settings.models,
    candidate: /^[a-z0-9][a-z0-9.-]*$/.test(props.modelId)
      ? props.modelId
      : slugify({ value: props.label }),
  })
  const model = agentModelConfigSchema.parse({
    id,
    label: props.label,
    shortName: agentModelShortName({ label: props.label }),
    description: props.description ?? '',
    provider: source.provider,
    providerName: source.providerName,
    model: props.modelId,
    runtime: source.runtime,
    auth: source.auth,
    command: source.command,
    apiKey: source.auth.type === 'api-key' ? source.apiKey : null,
    efforts: props.efforts ?? source.efforts,
    defaultEffort: props.defaultEffort ?? source.defaultEffort,
    enabled: true,
  })
  let next = normalizeSettings({
    settings: addConfiguredProvider({
      settings: { ...settings, models: [...settings.models, model] },
      providerName: model.providerName,
    }),
  })
  if (props.makeDefault)
    next = normalizeSettings({
      settings: {
        ...next,
        providerDefaults: { ...next.providerDefaults, [source.providerName]: id },
      },
    })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function syncAgentModelEfforts(props: {
  root: string
  models: { id: string; efforts: string[]; defaultEffort?: string }[]
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const byId = new Map(props.models.map((model) => [model.id, model]))
  const next = normalizeSettings({
    settings: {
      ...settings,
      models: settings.models.map((model) => {
        const update = byId.get(model.id)
        if (!update) return model
        return { ...model, efforts: update.efforts, defaultEffort: update.defaultEffort }
      }),
    },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}
