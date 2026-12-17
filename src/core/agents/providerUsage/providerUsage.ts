import {
  createAgentModelConnection,
  readAgentModelSettings,
} from '../agentModelSettings/agentModelSettings'
import { readCodexData } from '../agentModelSettings/discoverModels'
import { readClaudeUsage } from '../claudeAccounts/claudeUsage'
import { readAntigravityUsage } from './utils/readAntigravityUsage/readAntigravityUsage'

export type ProviderUsage =
  | { kind: 'balance'; balances: { currency: string; total: string }[] }
  | {
      kind: 'limits'
      windows: { minutes: number; usedPercent: number; resetsAt: number | null }[]
    }

export async function readProviderUsage(props: {
  root: string
  modelId: string
}): Promise<{ usage: ProviderUsage }> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find((candidate) => candidate.id === props.modelId)
  if (!model) throw new Error('Provider model not found.')
  const connection = createAgentModelConnection({ model })
  if (model.provider === 'deepseek' && model.auth.type === 'api-key') {
    const key = connection.env[model.auth.envKey]
    if (!key) throw new Error('Add a DeepSeek API key to see the balance.')
    const response = await fetch('https://api.deepseek.com/user/balance', {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok)
      throw new Error(`DeepSeek balance unavailable (HTTP ${response.status}).`)
    const body = (await response.json()) as {
      balance_infos?: { currency?: unknown; total_balance?: unknown }[]
    }
    if (!Array.isArray(body.balance_infos))
      throw new Error('DeepSeek returned an invalid balance.')
    const balances = body.balance_infos
      .filter(
        (item) =>
          typeof item.currency === 'string' &&
          typeof item.total_balance === 'string' &&
          /^\d+(?:\.\d+)?$/.test(item.total_balance),
      )
      .map((item) => ({
        currency: item.currency as string,
        total: item.total_balance as string,
      }))
    if (!balances.length) throw new Error('DeepSeek returned no balance.')
    return { usage: { kind: 'balance', balances } }
  }
  if (
    model.provider === 'openai' &&
    model.runtime === 'codex' &&
    model.auth.type === 'cli'
  ) {
    const result = await readCodexData({
      command: connection.command,
      cwd: props.root,
      env: connection.env,
      method: 'account/rateLimits/read',
    })
    const limits = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits
    const windows = [limits?.primary, limits?.secondary]
      .filter(
        (item) =>
          item &&
          typeof item.usedPercent === 'number' &&
          Number.isFinite(item.usedPercent) &&
          typeof item.windowDurationMins === 'number' &&
          item.windowDurationMins > 0,
      )
      .map((item) => ({
        minutes: item.windowDurationMins as number,
        usedPercent: item.usedPercent as number,
        resetsAt: typeof item.resetsAt === 'number' ? (item.resetsAt as number) : null,
      }))
    if (!windows.length)
      throw new Error('No Codex usage limits are available for this account.')
    return { usage: { kind: 'limits', windows } }
  }
  if (model.runtime === 'claude') {
    const windows = await readClaudeUsage({
      command: connection.command,
      cwd: props.root,
      env: connection.env,
    })
    return { usage: { kind: 'limits', windows } }
  }
  if (model.runtime === 'antigravity') {
    const { windows } = await readAntigravityUsage({
      command: connection.command,
      cwd: props.root,
      env: connection.env,
      model: model.model,
    })
    return { usage: { kind: 'limits', windows } }
  }
  throw new Error('Usage is not available for this provider configuration.')
}
