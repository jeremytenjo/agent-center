import { projectDataDirectory } from '../../../storage/projectDataDirectory/projectDataDirectory'
import type {
  AgentModelConfig,
  AgentModelSettings,
  AgentModelSummary,
} from '../../../../schemas/agentModel.schema'
import {
  resolveClaudeConfigDir,
  readClaudeAuthStatus,
  resolveClaudeCommand,
  claudeEnv,
} from '../../claudeAccounts/claudeAccounts'
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  accessSync,
  constants,
} from 'node:fs'
import { join, delimiter } from 'node:path'
import { homedir } from 'node:os'
import { resolveCodexCommand } from '../../codexAccounts/codexCommand'
import {
  aiProviderRequiredMessage,
  claudeSignInRequiredMessage,
} from '../../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import { hideAgentCredentials } from '../../agentHiddenEnvKeys/agentHiddenEnvKeys'
import { createHash } from 'node:crypto'

export const codexHomeKey = Symbol('projectCodexHome')

const claudeConfigDirKey = Symbol('projectClaudeConfigDir')

const claudeSignedInKey = Symbol('projectClaudeSignedIn')

export const providerConnectedKey = Symbol('projectProviderConnected')

export type ModelWithCodexHome = AgentModelConfig & {
  /** False when the desktop app knows this model's provider was never connected. */
  [providerConnectedKey]?: boolean
  [codexHomeKey]?: string
  /** null is Claude Code's own default config directory. */
  [claudeConfigDirKey]?: string | null
  [claudeSignedInKey]?: boolean
}

/** The project's Claude sign-in, read once per settings load. */
export async function withClaudeAccount(props: {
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
    : join(projectDataDirectory({ root: props.root }), 'dsh-home')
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

export function antigravityCommand(props: { override?: string | null }): {
  command: string
} {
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
  hideAgentCredentials({ env })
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
