import { resolveCodexAccount } from '../codexAccounts/codexAccounts'
import { resolveProviderRoot } from '../providerSource/providerSource'
import {
  resolveClaudeCommand,
  resolveClaudeConfigDir,
} from '../claudeAccounts/claudeAccounts'
import { discoverClaudeModels } from './discoverClaudeModels'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

import type { AgentModelAuth, AgentModelConfig } from '../../../schemas/agentModel.schema'

import {
  discoverAntigravityModels,
  readAgentModelSettings,
  resolveCodexCommand,
} from './agentModelSettings'

export type DiscoveredAgentModel = {
  id: string
  name: string
  description?: string
  efforts?: string[]
  defaultEffort?: string
}

export type DiscoverProviderModelsInput = {
  root: string
  provider: AgentModelConfig['provider']
  runtime: AgentModelConfig['runtime']
  command?: string
  auth: AgentModelAuth
  apiKey?: string
  modelId?: string
  baseUrl?: string
}

type CodexModel = {
  id?: unknown
  model?: unknown
  displayName?: unknown
  description?: unknown
  hidden?: unknown
  supportedReasoningEfforts?: unknown
  defaultReasoningEffort?: unknown
}

type DeepSeekModel = {
  id?: unknown
  name?: unknown
  display_name?: unknown
  description?: unknown
}

const codexModels = (data: CodexModel[]): DiscoveredAgentModel[] => {
  const seen = new Set<string>()
  const models: DiscoveredAgentModel[] = []
  for (const raw of data) {
    const id =
      typeof raw.id === 'string' ? raw.id : typeof raw.model === 'string' ? raw.model : ''
    if (!id || raw.hidden === true || seen.has(id)) continue
    seen.add(id)
    const efforts = Array.isArray(raw.supportedReasoningEfforts)
      ? [
          ...new Set(
            raw.supportedReasoningEfforts
              .map((option) =>
                option && typeof option === 'object' && 'reasoningEffort' in option
                  ? (option as { reasoningEffort?: unknown }).reasoningEffort
                  : undefined,
              )
              .filter(
                (value): value is string => typeof value === 'string' && value.length > 0,
              ),
          ),
        ]
      : []
    const defaultEffort =
      typeof raw.defaultReasoningEffort === 'string' &&
      efforts.includes(raw.defaultReasoningEffort)
        ? raw.defaultReasoningEffort
        : undefined
    models.push({
      id,
      name:
        typeof raw.displayName === 'string' && raw.displayName.trim()
          ? raw.displayName.trim()
          : id,
      ...(typeof raw.description === 'string' && raw.description.trim()
        ? { description: raw.description.trim() }
        : {}),
      ...(efforts.length ? { efforts } : {}),
      ...(defaultEffort ? { defaultEffort } : {}),
    })
  }
  return models
}

const fallbackName = (id: string): string =>
  id
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part, index) =>
      index === 0 && part.toLowerCase() === 'deepseek'
        ? 'DeepSeek'
        : `${part.charAt(0).toUpperCase()}${part.slice(1)}`,
    )
    .join(' ')

export const readCodexData = async (props: {
  command: string
  cwd: string
  method: string
  env?: NodeJS.ProcessEnv
}): Promise<any> => {
  const child = spawn(props.command, ['app-server', '--listen', 'stdio://'], {
    cwd: props.cwd,
    env: props.env ?? process.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let sequence = 0
  let stderr = ''
  const pending = new Map<
    number,
    {
      resolve: (value: any) => void
      reject: (error: Error) => void
      timer: NodeJS.Timeout
    }
  >()
  const fail = (error: Error): void => {
    pending.forEach((entry) => {
      clearTimeout(entry.timer)
      entry.reject(error)
    })
    pending.clear()
  }
  child.on('error', fail)
  child.on('exit', (code) =>
    fail(new Error(stderr.trim() || `Codex exited with code ${String(code)}.`)),
  )
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + String(chunk)).slice(-4000)
  })
  createInterface({ input: child.stdout }).on('line', (line) => {
    let message: { id?: number; result?: any; error?: { message?: string } }
    try {
      message = JSON.parse(line) as typeof message
    } catch {
      return
    }
    if (message.id === undefined) return
    const entry = pending.get(message.id)
    if (!entry) return
    clearTimeout(entry.timer)
    pending.delete(message.id)
    if (message.error)
      entry.reject(new Error(message.error.message ?? 'Codex request failed.'))
    else entry.resolve(message.result)
  })
  const call = (method: string, params: unknown = {}): Promise<any> =>
    new Promise((resolve, reject) => {
      const id = ++sequence
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`Codex ${method} timed out.`))
      }, 15_000)
      pending.set(id, { resolve, reject, timer })
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`)
    })
  const overall = setTimeout(() => {
    child.kill()
    fail(new Error('Codex did not respond while loading models.'))
  }, 20_000)
  try {
    await call('initialize', {
      clientInfo: { name: 'feature_manager', title: 'Agent Center', version: '1.0.0' },
      capabilities: {},
    })
    child.stdin.write(`${JSON.stringify({ method: 'initialized', params: {} })}\n`)
    const account = await call('account/read', { refreshToken: false })
    if (account?.requiresOpenaiAuth && !account.account)
      throw new Error('Sign in to Codex before loading models.')
    return await call(props.method, {})
  } finally {
    clearTimeout(overall)
    child.kill()
  }
}

const discoverDeepSeekModels = async (props: {
  apiKey: string
  baseUrl?: string
}): Promise<DiscoveredAgentModel[]> => {
  const baseUrl = (props.baseUrl ?? 'https://api.deepseek.com').replace(/\/$/, '')
  const response = await fetch(`${baseUrl}/models`, {
    headers: { Authorization: `Bearer ${props.apiKey}` },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(
      `DeepSeek returned ${response.status}${body ? `: ${body.slice(0, 200)}` : ''}.`,
    )
  }
  const body = (await response.json()) as { data?: DeepSeekModel[] }
  const seen = new Set<string>()
  const models: DiscoveredAgentModel[] = []
  for (const raw of Array.isArray(body.data) ? body.data : []) {
    const id = typeof raw.id === 'string' ? raw.id : ''
    if (!id || seen.has(id)) continue
    seen.add(id)
    const apiName =
      typeof raw.name === 'string'
        ? raw.name.trim()
        : typeof raw.display_name === 'string'
          ? raw.display_name.trim()
          : ''
    models.push({
      id,
      name: apiName || fallbackName(id),
      efforts: ['low', 'high', 'max'],
      defaultEffort: 'high',
      ...(typeof raw.description === 'string' && raw.description.trim()
        ? { description: raw.description.trim() }
        : {}),
    })
  }
  return models
}

export async function discoverProviderModels(
  props: DiscoverProviderModelsInput,
): Promise<DiscoveredAgentModel[]> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const saved = props.modelId
    ? settings.models.find((model) => model.id === props.modelId)
    : undefined
  if (props.runtime === 'antigravity') {
    const { models } = await discoverAntigravityModels({
      override:
        props.command?.trim() ||
        (saved?.runtime === 'antigravity' ? saved.command : null),
    })
    return models.map((model) => ({
      id: model.id,
      name: model.label,
      efforts: model.efforts,
      defaultEffort: model.efforts.includes('high') ? 'high' : model.efforts[0],
    }))
  }
  if (props.provider === 'anthropic') {
    if (props.runtime !== 'claude')
      throw new Error('Choose Claude Code to load Claude models.')
    return discoverClaudeModels({
      command: resolveClaudeCommand({
        override:
          props.command?.trim() || (saved?.runtime === 'claude' ? saved.command : null),
      }),
      configDir: await resolveClaudeConfigDir({
        root: props.root,
        account: settings.claudeAccount ?? 'machine',
      }),
    })
  }
  if (props.provider === 'openai') {
    if (props.runtime !== 'codex')
      throw new Error('Choose Codex CLI to load OpenAI models.')
    const command =
      props.command?.trim() ||
      (saved?.runtime === 'codex' ? saved.command : null) ||
      resolveCodexCommand()
    const account = await resolveCodexAccount({
      root: resolveProviderRoot({ root: props.root }).providerRoot,
      accountId: settings.codexAccountId,
    })
    const result = await readCodexData({
      command,
      cwd: props.root,
      method: 'model/list',
      env: { ...process.env, CODEX_HOME: account.home },
    })
    return codexModels(Array.isArray(result?.data) ? (result.data as CodexModel[]) : [])
  }
  if (props.provider === 'deepseek') {
    const envKey = props.auth.type === 'api-key' ? props.auth.envKey : 'DEEPSEEK_API_KEY'
    const key =
      props.apiKey?.trim() ||
      (saved?.auth.type === 'api-key' ? saved.apiKey : null) ||
      process.env[envKey]
    if (!key) throw new Error('Add a DeepSeek API key to load models.')
    return discoverDeepSeekModels({ apiKey: key, baseUrl: props.baseUrl })
  }
  throw new Error(
    'Loading models is available for Claude, OpenAI, DeepSeek, and Antigravity providers.',
  )
}

export async function listAvailableProviderModels(props: { root: string }): Promise<{
  providers: Record<string, DiscoveredAgentModel[]>
  errors: Record<string, string>
}> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const groups = new Map<string, AgentModelConfig[]>()
  for (const model of settings.models) {
    const group = groups.get(model.providerName)
    if (group) group.push(model)
    else groups.set(model.providerName, [model])
  }
  const providers: Record<string, DiscoveredAgentModel[]> = {}
  const errors: Record<string, string> = {}
  await Promise.all(
    [...groups.entries()].map(async ([providerName, models]) => {
      const source =
        models.find((model) => model.id === settings.providerDefaults[providerName]) ??
        models.find((model) => model.enabled) ??
        models[0]
      if (
        !source ||
        (source.provider !== 'anthropic' &&
          source.provider !== 'openai' &&
          source.provider !== 'deepseek' &&
          source.runtime !== 'antigravity')
      )
        return
      try {
        providers[providerName] = await discoverProviderModels({
          root: props.root,
          provider: source.provider,
          runtime: source.runtime,
          command: source.command ?? undefined,
          auth: source.auth,
          modelId: source.id,
        })
      } catch (error) {
        errors[providerName] =
          error instanceof Error ? error.message : 'Could not load provider models.'
      }
    }),
  )
  return { providers, errors }
}
