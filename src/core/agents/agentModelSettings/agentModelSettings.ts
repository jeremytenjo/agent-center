import { createHash } from 'node:crypto'
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { z } from 'zod'

import {
  agentModelShortName,
  claudeModels,
  connectedModelFor,
  defaultAgentModelSettings,
  knownModelEfforts,
} from '../../../lib/agentModels'
import { agentTypeStartModel } from '../../../lib/agentTypeStartModel/agentTypeStartModel'
import { resolveCodexAccount, listCodexAccounts } from '../codexAccounts/codexAccounts'
import {
  claudeEnv,
  readClaudeAuthStatus,
  resolveClaudeCommand,
  resolveClaudeConfigDir,
} from '../claudeAccounts/claudeAccounts'
import {
  globalProviderRoot,
  resolveProviderRoot,
  settingsRootFor,
  writeProviderSource,
  type ProviderSource,
} from '../providerSource/providerSource'
import {
  agentModelTypeDefaultSchema,
  agentModelConfigSchema,
  agentModelInputSchema,
  agentModelSettingsSchema,
  type AgentModelConfig,
  type AgentModelSettings,
  type AgentModelSettingsView,
  type AgentModelSummary,
} from '../../../schemas/agentModel.schema'
import { migrateAgentTypeKeys } from '../../../schemas/agentType.schema'
import {
  antigravitySessionModels,
  startAntigravity,
} from '../startAntigravity/startAntigravity'

const codexHomeKey = Symbol('projectCodexHome')
const claudeConfigDirKey = Symbol('projectClaudeConfigDir')
const claudeSignedInKey = Symbol('projectClaudeSignedIn')
const providerConnectedKey = Symbol('projectProviderConnected')
type ModelWithCodexHome = AgentModelConfig & {
  /** False when the desktop app knows this model's provider was never connected. */
  [providerConnectedKey]?: boolean
  [codexHomeKey]?: string
  /** null is Claude Code's own default config directory. */
  [claudeConfigDirKey]?: string | null
  [claudeSignedInKey]?: boolean
}

/** The project's Claude sign-in, read once per settings load. */
async function withClaudeAccount(props: {
  root: string
  settings: AgentModelSettings
  models: AgentModelConfig[]
}): Promise<AgentModelConfig[]> {
  if (!props.models.some((model) => model.runtime === 'claude')) return props.models
  const configDir = await resolveClaudeConfigDir({
    root: props.root,
    account: props.settings.claudeAccount ?? 'machine',
  })
  const configured = (props.settings.configuredProviders ?? []).includes('Claude')
  // Only probe the CLI once Claude is connected; until then it reads signed out.
  const status = configured ? await readClaudeAuthStatus({ configDir }) : null
  // An unanswered probe leaves sign-in unknown, so no sign-in error is shown.
  const signedIn = status ? (status.unknown ? undefined : status.signedIn) : false
  return props.models.map((model) =>
    model.runtime === 'claude'
      ? ({
          ...model,
          [claudeConfigDirKey]: configDir,
          [claudeSignedInKey]: signedIn,
        } as ModelWithCodexHome)
      : model,
  )
}

export type AgentModelConnection = {
  command: string
  env: NodeJS.ProcessEnv
  signature: string
}

const configDirectory = (props: { root: string }): string =>
  join(settingsRootFor({ root: props.root }).settingsRoot, '.agent-center')
const configFile = (props: { root: string }): string =>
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

import { resolveCodexCommand } from '../codexAccounts/codexCommand'
import {
  aiProviderRequiredMessage,
  claudeSignInRequiredMessage,
} from '../../../lib/projectSetup/providerSetupSteps'

export { resolveCodexCommand }

export function resolveDshCommand(props: { override?: string | null } = {}): string {
  if (props.override) return props.override
  if (process.env.AC_DSH_COMMAND) return process.env.AC_DSH_COMMAND
  const bundled =
    '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
  if (process.platform === 'darwin' && existsSync(bundled)) return bundled
  return 'dsh'
}

let dshHomeProbe: { configured: string; writable: boolean } | null = null

const canWriteDirectory = (directory: string): boolean => {
  try {
    mkdirSync(directory, { recursive: true })
    const probe = join(directory, `.agent-center-probe-${process.pid}`)
    writeFileSync(probe, '')
    rmSync(probe, { force: true })
    return true
  } catch {
    return false
  }
}

/**
 * The home a spawned dsh writes to. Agent Center can run inside a sandbox that
 * makes the user's home read-only, which stops dsh from writing its profile, so
 * fall back to a repository-local home; dsh bootstraps its profiles there.
 */
export function resolveDshHome(props: { root: string }): string {
  const configured = (process.env.DSH_HOME ?? '').trim() || join(homedir(), '.dsh')
  if (!dshHomeProbe || dshHomeProbe.configured !== configured) {
    dshHomeProbe = { configured, writable: canWriteDirectory(configured) }
  }
  return dshHomeProbe.writable
    ? configured
    : join(props.root, '.agent-center', 'dsh-home')
}

export function isCommandAvailable(props: { command: string }): boolean {
  if (props.command.includes('/')) {
    try {
      accessSync(props.command, constants.X_OK)
      return true
    } catch {
      return false
    }
  }
  return (process.env.PATH ?? '').split(delimiter).some((directory) => {
    if (!directory) return false
    try {
      accessSync(join(directory, props.command), constants.X_OK)
      return true
    } catch {
      return false
    }
  })
}

function antigravityCommand(props: { override?: string | null }): { command: string } {
  const local = join(
    homedir(),
    '.local',
    'bin',
    process.platform === 'win32' ? 'agy.exe' : 'agy',
  )
  return {
    command:
      props.override ||
      process.env.AC_AGY_COMMAND ||
      (isCommandAvailable({ command: 'agy' })
        ? 'agy'
        : existsSync(local)
          ? local
          : 'agy'),
  }
}

export function agentModelCommand(props: {
  model: AgentModelConfig
  commandOverride?: string
  dshCommandOverride?: string
}): string {
  if (props.model.runtime === 'codex')
    return resolveCodexCommand({ override: props.commandOverride ?? props.model.command })
  if (props.model.runtime === 'claude')
    return resolveClaudeCommand({ override: props.model.command })
  if (props.model.runtime === 'antigravity')
    return antigravityCommand({ override: props.model.command }).command
  return resolveDshCommand({ override: props.dshCommandOverride ?? props.model.command })
}

export function summarizeAgentModel(props: {
  model: AgentModelConfig
}): AgentModelSummary {
  const { apiKey: _apiKey, ...model } = props.model
  const envKey = props.model.auth.type === 'api-key' ? props.model.auth.envKey : null
  const hasApiKey = envKey ? Boolean(props.model.apiKey || process.env[envKey]) : false
  const command = agentModelCommand({ model: props.model })
  const commandAvailable = isCommandAvailable({ command })
  const codexHome =
    (props.model as ModelWithCodexHome)[codexHomeKey] ??
    process.env.CODEX_HOME ??
    join(homedir(), '.codex')
  const codexSignedIn = existsSync(join(codexHome, 'auth.json'))
  const claudeSignedIn = Boolean((props.model as ModelWithCodexHome)[claudeSignedInKey])
  const cliReady =
    props.model.auth.type === 'cli' &&
    (props.model.runtime === 'codex'
      ? codexSignedIn
      : props.model.runtime === 'claude'
        ? claudeSignedIn
        : true)
  return {
    ...model,
    hasApiKey,
    commandAvailable,
    resolvedCommand: command,
    ready: commandAvailable && (cliReady || hasApiKey),
    ...(props.model.runtime === 'codex' && props.model.auth.type === 'cli'
      ? { signedIn: codexSignedIn }
      : {}),
    ...(props.model.runtime === 'claude' ? { signedIn: claudeSignedIn } : {}),
  }
}

export function agentModelRuntimeError(props: {
  model: AgentModelConfig
  commandOverride?: string
  dshCommandOverride?: string
}): string | null {
  if ((props.model as ModelWithCodexHome)[providerConnectedKey] === false)
    return aiProviderRequiredMessage
  if (props.model.auth.type === 'api-key') {
    const key = props.model.apiKey ?? process.env[props.model.auth.envKey]
    if (!key)
      return `${props.model.label} needs an API key. Add one in Agent Center model settings.`
  }
  const command = agentModelCommand({
    model: props.model,
    commandOverride: props.commandOverride,
    dshCommandOverride: props.dshCommandOverride,
  })
  if (!isCommandAvailable({ command }))
    return `The ${props.model.runtime === 'codex' ? 'Codex' : props.model.runtime === 'claude' ? 'Claude Code' : props.model.runtime === 'antigravity' ? 'Antigravity' : 'DeepSeek harness'} CLI was not found at ${command}. Set a command in Agent Center model settings.`
  if (
    props.model.runtime === 'claude' &&
    (props.model as ModelWithCodexHome)[claudeSignedInKey] === false
  )
    return claudeSignInRequiredMessage
  return null
}

export function createAgentModelConnection(props: {
  model: AgentModelConfig
  commandOverride?: string
  dshCommandOverride?: string
}): AgentModelConnection {
  const command = agentModelCommand(props)
  const claudeConfigDir = (props.model as ModelWithCodexHome)[claudeConfigDirKey] ?? null
  const env: NodeJS.ProcessEnv =
    props.model.runtime === 'claude'
      ? claudeEnv({ configDir: claudeConfigDir })
      : { ...process.env }
  let secret = ''
  const codexHome = (props.model as ModelWithCodexHome)[codexHomeKey]
  if (props.model.runtime === 'codex' && codexHome) env.CODEX_HOME = codexHome
  if (props.model.auth.type === 'api-key') {
    const key = props.model.apiKey ?? process.env[props.model.auth.envKey]
    if (!key)
      throw new Error(
        `${props.model.label} needs an API key. Add one in Agent Center model settings.`,
      )
    env[props.model.auth.envKey] = key
    secret = key
  }
  const signature = [
    props.model.runtime,
    command,
    props.model.auth.type,
    props.model.runtime === 'codex'
      ? (codexHome ?? '')
      : props.model.runtime === 'claude'
        ? (claudeConfigDir ?? '')
        : '',
    secret ? createHash('sha256').update(secret).digest('hex') : '',
  ].join('|')
  return { command, env, signature }
}

function addConfiguredProvider(props: {
  settings: AgentModelSettings
  providerName: string
}): AgentModelSettings {
  const current = props.settings.configuredProviders ?? []
  return {
    ...props.settings,
    configuredProviders: [...new Set([...current, props.providerName])],
  }
}

function normalizeSettings(props: { settings: AgentModelSettings }): AgentModelSettings {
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

function settingsView(props: { settings: AgentModelSettings }): AgentModelSettingsView {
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

const slugify = (props: { value: string }): string =>
  props.value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'model'

const uniqueId = (props: { models: AgentModelConfig[]; candidate: string }): string => {
  let id = props.candidate
  let suffix = 2
  while (props.models.some((model) => model.id === id)) {
    id = `${props.candidate}-${suffix}`
    suffix += 1
  }
  return id
}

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
  const targets = settings.models.filter(
    (model) => model.providerName === providerName && model.auth.type === 'api-key',
  )
  if (targets.length === 0) throw new Error('This provider does not use an API key.')
  const targetIds = new Set(targets.map((model) => model.id))
  const next = normalizeSettings({
    settings: addConfiguredProvider({
      settings: {
        ...settings,
        models: settings.models.map((model) =>
          targetIds.has(model.id) ? { ...model, apiKey } : model,
        ),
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
    settings.models.find((model) => model.providerName === props.providerName)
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

export async function setPlanningModel(props: {
  root: string
  id: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === props.id && candidate.enabled,
  )
  if (!model) throw new Error('Choose an enabled model for feature planning.')
  const next = normalizeSettings({ settings: { ...settings, planningModelId: props.id } })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setPlanningEffort(props: {
  root: string
  effort: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === settings.planningModelId,
  )
  const efforts = model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  if (!efforts.includes(props.effort))
    throw new Error(`The create feature model supports ${efforts.join(', ')} effort.`)
  const next = normalizeSettings({
    settings: { ...settings, planningEffort: props.effort },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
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

/**
 * The model and effort a new conversation of one type starts with: the type's
 * settings default, then the project default for a built-in type, then the
 * type's own default. Built-in types ship a fixed model that need not be the
 * one the project chose.
 */
export async function resolveAgentTypeModelDefault(props: {
  root: string
  typeId: string
  builtIn: boolean
  typeModelId: string
  typeEffort: string
}): Promise<{ modelId: string; effort: string }> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  return typeModelDefault({ ...props, settings })
}

/** The model and effort each type's new conversations start with. */
export async function listAgentTypeStartDefaults(props: {
  root: string
  types: { id: string; builtIn: boolean; defaultModelId: string; defaultEffort: string }[]
}): Promise<{ startDefaults: Record<string, { modelId: string; effort: string }> }> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  return {
    startDefaults: Object.fromEntries(
      props.types.map((type) => [
        type.id,
        typeModelDefault({
          settings,
          typeId: type.id,
          builtIn: type.builtIn,
          typeModelId: type.defaultModelId,
          typeEffort: type.defaultEffort,
        }),
      ]),
    ),
  }
}

function typeModelDefault(props: {
  settings: AgentModelSettings
  typeId: string
  builtIn: boolean
  typeModelId: string
  typeEffort: string
}): { modelId: string; effort: string } {
  return agentTypeStartModel({
    settings: settingsView({ settings: props.settings }),
    type: {
      id: props.typeId,
      builtIn: props.builtIn,
      defaultModelId: props.typeModelId,
      defaultEffort: props.typeEffort,
    },
  }).start
}

/**
 * Set the model and effort a new conversation starts with for one agent type.
 * The type definition keeps its own defaults; this overrides them per machine.
 */
export async function setAgentTypeDefault(props: {
  root: string
  typeId: string
  modelId?: string
  effort?: string
}): Promise<AgentModelSettingsView> {
  const typeId = props.typeId.trim()
  if (!typeId) throw new Error('Choose an agent type.')
  const { settings } = await readAgentModelSettings({ root: props.root })
  const view = settingsView({ settings })
  const current = view.typeDefaults[typeId]
  const modelId = props.modelId ?? current?.modelId ?? view.defaultModelId
  const model = view.models.find(
    (candidate) => candidate.id === modelId && candidate.enabled,
  )
  if (!model) throw new Error('Choose an enabled model for this agent type.')
  const efforts = model.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  const requested = props.effort ?? current?.effort ?? model.defaultEffort ?? efforts[0]
  const effort = efforts.includes(requested)
    ? requested
    : model.defaultEffort && efforts.includes(model.defaultEffort)
      ? model.defaultEffort
      : efforts[0]
  const next = normalizeSettings({
    settings: {
      ...settings,
      typeDefaults: { ...settings.typeDefaults, [typeId]: { modelId, effort } },
    },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function clearAgentTypeDefault(props: {
  root: string
  typeId: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const typeDefaults = { ...settings.typeDefaults }
  delete typeDefaults[props.typeId]
  const next = normalizeSettings({ settings: { ...settings, typeDefaults } })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setCommitMessageModel(props: {
  root: string
  id: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === props.id && candidate.enabled,
  )
  if (!model) throw new Error('Choose an enabled model for commit messages.')
  const next = normalizeSettings({
    settings: { ...settings, commitMessageModelId: props.id },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setCommitMessageEffort(props: {
  root: string
  effort: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === settings.commitMessageModelId,
  )
  const efforts = model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  if (!efforts.includes(props.effort))
    throw new Error(`The commit message model supports ${efforts.join(', ')} effort.`)
  const next = normalizeSettings({
    settings: { ...settings, commitMessageEffort: props.effort },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setDefaultAgentEffort(props: {
  root: string
  effort: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === settings.defaultModelId,
  )
  const efforts = model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  if (!efforts.includes(props.effort))
    throw new Error(`The global default model supports ${efforts.join(', ')} effort.`)
  const next = normalizeSettings({
    settings: { ...settings, defaultEffort: props.effort },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setDefaultAgentModel(props: {
  root: string
  id: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find((candidate) => candidate.id === props.id)
  if (!model || !model.enabled) throw new Error('Choose an enabled model as the default.')
  const next = { ...settings, defaultModelId: props.id }
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

/**
 * Use the project default model and effort everywhere a default is chosen: each
 * listed agent type, feature planning, and commit messages. One write, so the
 * settings never end up half applied.
 */
export async function applyDefaultModelEverywhere(props: {
  root: string
  typeIds: string[]
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const view = settingsView({ settings })
  const model = view.models.find(
    (candidate) => candidate.id === view.defaultModelId && candidate.enabled,
  )
  if (!model) throw new Error('Choose an enabled project default model first.')
  const modelId = view.defaultModelId
  const effort = view.defaultEffort
  const next = normalizeSettings({
    settings: {
      ...settings,
      planningModelId: modelId,
      planningEffort: effort,
      commitMessageModelId: modelId,
      commitMessageEffort: effort,
      typeDefaults: {
        ...settings.typeDefaults,
        ...Object.fromEntries(
          props.typeIds.map((typeId) => [typeId, { modelId, effort }]),
        ),
      },
    },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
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
