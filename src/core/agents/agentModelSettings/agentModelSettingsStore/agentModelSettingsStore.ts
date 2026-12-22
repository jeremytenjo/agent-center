import { join, dirname, resolve } from 'node:path'
import {
  settingsRootFor,
  resolveProviderRoot,
  globalProviderRoot,
  type ProviderSource,
  writeProviderSource,
} from '../../providerSource/providerSource'
import { z } from 'zod'
import {
  agentModelTypeDefaultSchema,
  type AgentModelSettings,
  type AgentModelSettingsView,
  agentModelSettingsSchema,
  type AgentModelConfig,
} from '../../../../schemas/agentModel.schema'
import { migrateAgentTypeKeys } from '../../../../schemas/agentType.schema'
import { mkdir, chmod, writeFile, rename, readFile } from 'node:fs/promises'
import {
  knownModelEfforts,
  defaultAgentModelSettings,
  connectedModelFor,
} from '../../../../modules/providers/core/agentModels/agentModels'
import {
  type ModelWithCodexHome,
  codexHomeKey,
  summarizeAgentModel,
  providerConnectedKey,
  withClaudeAccount,
} from '../agentModelConnection/agentModelConnection'
import { resolveCodexAccount } from '../../codexAccounts/codexAccounts'
import { rmSync, existsSync } from 'node:fs'

const configDirectory = (props: { root: string }): string =>
  join(settingsRootFor({ root: props.root }).settingsRoot, '.agent-center')

export const configFile = (props: { root: string }): string =>
  join(configDirectory(props), 'agent-models.json')

/** A project's own default choices while it uses global or shared accounts. */
const projectDefaultsFile = (props: { root: string }): string =>
  join(configDirectory(props), 'agent-model-defaults.json')

/** Settings that belong to the provider accounts, wherever they are shared from. */
const accountKeys = [
  'models',
  'configuredProviders',
  'providerDefaults',
  'codexAccountId',
  'claudeAccount',
] as const

const projectDefaultsSchema = z
  .object({
    defaultModelId: z.string().min(1).optional(),
    defaultEffort: z.string().trim().min(1).max(40).optional(),
    commitMessageModelId: z.string().min(1).max(64).optional(),
    commitMessageEffort: z.string().trim().min(1).max(40).optional(),
    planningModelId: z.string().min(1).max(64).optional(),
    planningEffort: z.string().trim().min(1).max(40).optional(),
    typeDefaults: z
      .record(z.string().trim().min(1).max(64), agentModelTypeDefaultSchema)
      .transform(migrateAgentTypeKeys)
      .optional(),
  })
  .strip()

async function writePrivateJson(props: { file: string; value: unknown }): Promise<void> {
  const directory = dirname(props.file)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await chmod(directory, 0o700).catch(() => undefined)
  const temporary = `${props.file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(props.value, null, 2)}\n`, { mode: 0o600 })
  await chmod(temporary, 0o600)
  await rename(temporary, props.file)
}

export function normalizeSettings(props: {
  settings: AgentModelSettings
}): AgentModelSettings {
  const models = props.settings.models.map((model) => {
    const known = knownModelEfforts[model.model] ?? knownModelEfforts[model.id]
    const efforts =
      known ??
      (model.efforts?.length ? [...new Set(model.efforts)] : ['low', 'medium', 'high'])
    const defaultEffort =
      model.defaultEffort && efforts.includes(model.defaultEffort)
        ? model.defaultEffort
        : efforts.includes('high')
          ? 'high'
          : efforts.includes('medium')
            ? 'medium'
            : efforts[0]
    return { ...model, efforts, defaultEffort }
  })
  const enabled = models.filter((model) => model.enabled)
  if (enabled.length === 0) throw new Error('Keep at least one model enabled.')
  const availableProviders = new Set(models.map((model) => model.providerName))
  const configuredProviders = [
    ...new Set(
      (props.settings.configuredProviders ?? []).filter((providerName) =>
        availableProviders.has(providerName),
      ),
    ),
  ]
  const configuredEnabled = enabled.filter((model) =>
    configuredProviders.includes(model.providerName),
  )
  // With no provider opt-in, keep the internal defaults usable while the view
  // stays empty until the project adds a provider.
  const selectable = configuredEnabled.length > 0 ? configuredEnabled : enabled
  const providerDefaults: Record<string, string> = {}
  for (const model of selectable) {
    const current = props.settings.providerDefaults[model.providerName]
    const candidates = selectable.filter(
      (candidate) => candidate.providerName === model.providerName,
    )
    if (!(model.providerName in providerDefaults))
      providerDefaults[model.providerName] = candidates.some(
        (candidate) => candidate.id === current,
      )
        ? current
        : candidates[0].id
  }
  const defaultModelId = selectable.some(
    (model) => model.id === props.settings.defaultModelId,
  )
    ? props.settings.defaultModelId
    : (Object.values(providerDefaults)[0] ?? selectable[0].id)
  const defaultModel = models.find((model) => model.id === defaultModelId)
  const defaultEfforts = defaultModel?.efforts?.length
    ? defaultModel.efforts
    : ['low', 'medium', 'high']
  const requestedEffort = props.settings.defaultEffort ?? ''
  const defaultEffort = defaultEfforts.includes(requestedEffort)
    ? requestedEffort
    : defaultModel?.defaultEffort && defaultEfforts.includes(defaultModel.defaultEffort)
      ? defaultModel.defaultEffort
      : defaultEfforts.includes('medium')
        ? 'medium'
        : defaultEfforts[0]
  const enabledModelIds = new Set(selectable.map((model) => model.id))
  const commitMessageModelId =
    props.settings.commitMessageModelId &&
    enabledModelIds.has(props.settings.commitMessageModelId)
      ? props.settings.commitMessageModelId
      : defaultModelId
  const commitModel = models.find((model) => model.id === commitMessageModelId)
  const commitEfforts = commitModel?.efforts?.length
    ? commitModel.efforts
    : ['low', 'medium', 'high']
  const requestedCommitEffort = props.settings.commitMessageEffort ?? ''
  const commitMessageEffort = commitEfforts.includes(requestedCommitEffort)
    ? requestedCommitEffort
    : commitModel?.defaultEffort && commitEfforts.includes(commitModel.defaultEffort)
      ? commitModel.defaultEffort
      : commitEfforts.includes('medium')
        ? 'medium'
        : commitEfforts[0]
  const planningModelId =
    props.settings.planningModelId && enabledModelIds.has(props.settings.planningModelId)
      ? props.settings.planningModelId
      : defaultModelId
  const planningModel = models.find((model) => model.id === planningModelId)
  const planningEfforts = planningModel?.efforts?.length
    ? planningModel.efforts
    : ['low', 'medium', 'high']
  const requestedPlanningEffort =
    props.settings.planningEffort ??
    (planningModelId === defaultModelId ? defaultEffort : '')
  const planningEffort = planningEfforts.includes(requestedPlanningEffort)
    ? requestedPlanningEffort
    : planningModel?.defaultEffort &&
        planningEfforts.includes(planningModel.defaultEffort)
      ? planningModel.defaultEffort
      : planningEfforts.includes('medium')
        ? 'medium'
        : planningEfforts[0]
  const typeDefaults: Record<string, { modelId: string; effort: string }> = {}
  for (const [typeId, value] of Object.entries(props.settings.typeDefaults ?? {})) {
    const model = models.find(
      (candidate) => candidate.id === value.modelId && candidate.enabled,
    )
    if (!model) continue
    const efforts = model.efforts?.length ? model.efforts : ['low', 'medium', 'high']
    const effort = efforts.includes(value.effort)
      ? value.effort
      : model.defaultEffort && efforts.includes(model.defaultEffort)
        ? model.defaultEffort
        : efforts[0]
    typeDefaults[typeId] = { modelId: model.id, effort }
  }
  return {
    ...props.settings,
    configuredProviders,
    models,
    providerDefaults,
    typeDefaults,
    defaultModelId,
    defaultEffort,
    commitMessageModelId,
    commitMessageEffort,
    planningModelId,
    planningEffort,
  }
}

export function settingsView(props: {
  settings: AgentModelSettings
}): AgentModelSettingsView {
  const settings = normalizeSettings({ settings: props.settings })
  const configuredProviders = settings.configuredProviders ?? []
  const codexHome = settings.models
    .map((model) => (model as ModelWithCodexHome)[codexHomeKey])
    .find(Boolean)
  return {
    codexAccountId: settings.codexAccountId ?? null,
    claudeAccount: settings.claudeAccount ?? 'machine',
    configuredProviders,
    defaultModelId: settings.defaultModelId,
    defaultEffort: settings.defaultEffort,
    commitMessageModelId: settings.commitMessageModelId ?? settings.defaultModelId,
    commitMessageEffort:
      settings.commitMessageEffort ??
      settings.models.find((model) => model.id === settings.commitMessageModelId)
        ?.defaultEffort ??
      'medium',
    planningModelId: settings.planningModelId ?? settings.defaultModelId,
    planningEffort: settings.planningEffort ?? settings.defaultEffort,
    providerDefaults: Object.fromEntries(
      Object.entries(settings.providerDefaults).filter(([providerName]) =>
        configuredProviders.includes(providerName),
      ),
    ),
    typeDefaults: settings.typeDefaults,
    models: settings.models
      .filter((model) => configuredProviders.includes(model.providerName))
      .map((model) =>
        summarizeAgentModel({
          model: { ...model, [codexHomeKey]: codexHome } as ModelWithCodexHome,
        }),
      ),
  }
}

/**
 * The settings a project runs with. A project on global or shared accounts
 * reads the providers from the account owner and keeps its own defaults.
 */
export async function readAgentModelSettings(props: {
  root: string
}): Promise<{ settings: AgentModelSettings; file: string }> {
  const resolved = resolveProviderRoot({ root: props.root }).providerRoot
  const global = globalProviderRoot().root
  let provider = await readSettingsFile({ root: resolved })
  let providerRoot = resolved
  // A project whose own or shared accounts have no provider uses the Agent
  // Center accounts, so a missing provider only shows when none exist anywhere.
  if (
    global &&
    resolved !== resolve(global) &&
    !hasConfiguredProvider({ settings: provider.settings })
  ) {
    providerRoot = resolve(global)
    provider = await readSettingsFile({ root: providerRoot })
  }
  let result = provider
  if (providerRoot !== resolve(props.root)) {
    const { defaults } = await readProjectDefaults(props)
    // Each project override replaces one inherited value; agent type
    // defaults override per type.
    result = {
      settings: {
        ...provider.settings,
        ...defaults,
        typeDefaults: { ...provider.settings.typeDefaults, ...defaults.typeDefaults },
      },
      file: provider.file,
    }
  }
  return {
    settings: markConnectedProviders({ settings: result.settings }),
    file: result.file,
  }
}

function hasConfiguredProvider(props: { settings: AgentModelSettings }): boolean {
  const available = new Set(props.settings.models.map((model) => model.providerName))
  return (props.settings.configuredProviders ?? []).some((name) => available.has(name))
}

/**
 * The desktop app sets up projects through connected providers, so a model
 * whose provider was never connected must not run on its built-in defaults.
 * Outside the desktop app, unconnected built-in models stay usable.
 */
function markConnectedProviders(props: {
  settings: AgentModelSettings
}): AgentModelSettings {
  if (!globalProviderRoot().root) return props.settings
  const connected = props.settings.configuredProviders ?? []
  return {
    ...props.settings,
    models: props.settings.models.map(
      (model) =>
        ({
          ...model,
          [providerConnectedKey]: connected.includes(model.providerName),
        }) as ModelWithCodexHome,
    ),
  }
}

async function readProjectDefaults(props: {
  root: string
}): Promise<{ defaults: Partial<AgentModelSettings> }> {
  try {
    const parsed = projectDefaultsSchema.safeParse(
      JSON.parse(await readFile(projectDefaultsFile(props), 'utf8')),
    )
    return { defaults: parsed.success ? parsed.data : {} }
  } catch {
    return { defaults: {} }
  }
}

async function readSettingsFile(props: {
  root: string
}): Promise<{ settings: AgentModelSettings; file: string }> {
  const file = configFile(props)
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      const account = await resolveCodexAccount({
        root: props.root,
        accountId: defaultAgentModelSettings.codexAccountId,
      })
      const models = defaultAgentModelSettings.models.map((model) => ({
        ...model,
        [codexHomeKey]: account.home,
      }))
      return {
        settings: {
          ...defaultAgentModelSettings,
          models: await withClaudeAccount({
            root: props.root,
            settings: defaultAgentModelSettings,
            models,
          }),
        },
        file,
      }
    }
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(
      'Agent model settings are not valid JSON. Fix or remove .agent-center/agent-models.json.',
    )
  }
  const result = agentModelSettingsSchema.safeParse(parsed)
  if (!result.success)
    throw new Error(
      `Agent model settings are invalid: ${result.error.issues.map((issue) => issue.message).join('; ')}`,
    )
  const account = await resolveCodexAccount({
    root: props.root,
    accountId: result.data.codexAccountId,
  })
  const models = result.data.models.map((model) => ({
    ...model,
    [codexHomeKey]: account.home,
  }))
  return {
    settings: {
      ...result.data,
      models: await withClaudeAccount({
        root: props.root,
        settings: result.data,
        models,
      }),
    },
    file,
  }
}

export async function writeAgentModelSettings(props: {
  root: string
  settings: AgentModelSettings
}): Promise<void> {
  const settings = normalizeSettings({ settings: props.settings })
  const parsed = agentModelSettingsSchema.parse(settings)
  const { providerRoot } = resolveProviderRoot({ root: props.root })
  if (providerRoot === resolve(props.root)) {
    await writePrivateJson({ file: configFile(props), value: parsed })
    return
  }
  // Account changes go to the account owner. The project keeps only the
  // defaults it changed, so every other default follows the account owner.
  const provider = (await readSettingsFile({ root: providerRoot })).settings
  const accounts = Object.fromEntries(accountKeys.map((key) => [key, parsed[key]]))
  const inherited = agentModelSettingsSchema.parse(
    normalizeSettings({ settings: { ...provider, ...accounts } }),
  )
  await writePrivateJson({ file: configFile({ root: providerRoot }), value: inherited })
  await writePrivateJson({
    file: projectDefaultsFile(props),
    value: projectOverrides({ settings: parsed, inherited }).overrides,
  })
}

const defaultKeys = [
  'defaultModelId',
  'defaultEffort',
  'commitMessageModelId',
  'commitMessageEffort',
  'planningModelId',
  'planningEffort',
] as const

/** The project defaults that differ from the ones it inherits. */
function projectOverrides(props: {
  settings: Partial<AgentModelSettings>
  inherited: AgentModelSettings
}): { overrides: z.infer<typeof projectDefaultsSchema> } {
  const overrides: z.infer<typeof projectDefaultsSchema> = {}
  defaultKeys.forEach((key) => {
    const value = props.settings[key]
    if (value !== undefined && value !== props.inherited[key]) overrides[key] = value
  })
  const typeDefaults = Object.fromEntries(
    Object.entries(props.settings.typeDefaults ?? {}).filter(([typeId, value]) => {
      const inherited = props.inherited.typeDefaults[typeId]
      return inherited?.modelId !== value.modelId || inherited.effort !== value.effort
    }),
  )
  if (Object.keys(typeDefaults).length) overrides.typeDefaults = typeDefaults
  return { overrides: projectDefaultsSchema.parse(overrides) }
}

/**
 * Which defaults a project on shared or Agent Center accounts sets itself,
 * as setting keys and `typeDefaults:<type id>` entries.
 */
export async function listProjectDefaultOverrides(props: {
  root: string
}): Promise<{ overrides: string[] }> {
  const { providerRoot } = resolveProviderRoot({ root: props.root })
  if (providerRoot === resolve(props.root)) return { overrides: [] }
  const inherited = normalizeSettings({
    settings: (await readSettingsFile({ root: providerRoot })).settings,
  })
  const { settings } = await readAgentModelSettings(props)
  const { overrides } = projectOverrides({
    settings: normalizeSettings({ settings }),
    inherited,
  })
  return {
    overrides: [
      ...defaultKeys.filter((key) => key in overrides),
      ...Object.keys(overrides.typeDefaults ?? {}).map(
        (typeId) => `typeDefaults:${typeId}`,
      ),
    ],
  }
}

/** Drops a project's own defaults so it follows its account owner again. */
export async function resetProjectDefaults(props: {
  root: string
}): Promise<AgentModelSettingsView> {
  rmSync(projectDefaultsFile(props), { force: true })
  return listAgentModelSettings(props)
}

/**
 * Changes where a project's provider accounts come from. A project that
 * starts its own accounts begins with a copy of the ones it used, so it
 * overrides them instead of starting empty.
 */
export async function changeProviderSource(props: {
  root: string
  source: ProviderSource
}): Promise<{ source: ProviderSource; providerRoot: string }> {
  const seed =
    props.source.type === 'own' && !existsSync(configFile(props))
      ? (await readAgentModelSettings(props)).settings
      : null
  const result = await writeProviderSource(props)
  if (seed) await writeAgentModelSettings({ root: props.root, settings: seed })
  return result
}

export async function listAgentModelSettings(props: {
  root: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  return settingsView({ settings })
}

export async function resolveAgentModelConfig(props: {
  root: string
  id: string | undefined
}): Promise<AgentModelConfig> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const normalized = normalizeSettings({ settings })
  const enabled = normalized.models.filter((model) => model.enabled)
  // A model whose provider the accounts never connected runs on their default.
  const choice = connectedModelChoice({
    settings,
    modelId: props.id ?? normalized.defaultModelId,
    effort: normalized.defaultEffort,
  })
  const model =
    enabled.find((candidate) => candidate.id === choice.modelId) ??
    enabled.find((candidate) => candidate.id === normalized.defaultModelId) ??
    enabled[0]
  if (!model) throw new Error('No agent models are enabled.')
  return model
}

/** The effective default for a type: the settings override, then the type's own. */
/**
 * The model and effort a conversation runs with. A model whose provider the
 * project's accounts never connected falls back to their default model and
 * effort, so a project without its own providers uses the Agent Center ones.
 * With no connected provider at all the choice is kept and readiness reports it.
 */
export function connectedModelChoice(props: {
  settings: AgentModelSettings
  modelId: string
  effort: string
}): { modelId: string; effort: string } {
  const view = settingsView({ settings: props.settings })
  return (
    connectedModelFor({
      models: view.models,
      defaultModelId: view.defaultModelId,
      defaultEffort: view.defaultEffort,
      modelId: props.modelId,
      effort: props.effort,
    }) ?? { modelId: props.modelId, effort: props.effort }
  )
}
