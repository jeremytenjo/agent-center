import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

export type UsageWindow = {
  minutes: number
  usedPercent: number
  resetsAt: number | null
}

/** Claude Code's subscription windows, by the ids `get_usage` reports. */
const CLAUDE_WINDOWS: Record<string, number> = {
  five_hour: 5 * 60,
  seven_day: 7 * 24 * 60,
}

type GetUsageResponse = {
  rate_limits_available?: boolean
  rate_limits?: Record<
    string,
    { utilization?: unknown; resets_at?: unknown } | null
  > | null
}

/** Turn a `get_usage` response into usage windows; percentages are already 0–100. */
export function claudeUsageWindows(response: GetUsageResponse): UsageWindow[] {
  if (!response.rate_limits_available || !response.rate_limits)
    throw new Error('Claude usage limits are not available for this account.')
  const windows: UsageWindow[] = []
  for (const [id, minutes] of Object.entries(CLAUDE_WINDOWS)) {
    const window = response.rate_limits[id]
    if (!window || typeof window.utilization !== 'number') continue
    if (!Number.isFinite(window.utilization)) continue
    const resetsAt =
      typeof window.resets_at === 'string' ? Date.parse(window.resets_at) : Number.NaN
    windows.push({
      minutes,
      usedPercent: Math.min(100, Math.max(0, window.utilization)),
      resetsAt: Number.isFinite(resetsAt) ? Math.round(resetsAt / 1000) : null,
    })
  }
  if (!windows.length) throw new Error('Claude returned no usage limits.')
  return windows
}

/**
 * Ask Claude Code for the account's usage limits. This is the same `get_usage`
 * control request the Claude Agent SDK sends; it answers without a model turn
 * and, with session persistence off, leaves no session behind.
 */
export async function readClaudeUsage(props: {
  command: string
  cwd: string
  env: NodeJS.ProcessEnv
  timeoutMs?: number
}): Promise<UsageWindow[]> {
  const child = spawn(
    props.command,
    [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--no-session-persistence',
    ],
    { cwd: props.cwd, env: props.env, stdio: ['pipe', 'pipe', 'pipe'] },
  )
  const requestId = `usage-${process.pid}-${Date.now()}`
  try {
    const response = await new Promise<GetUsageResponse>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Claude took too long to report usage.')),
        props.timeoutMs ?? 15_000,
      )
      let stderr = ''
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + String(chunk)).slice(-2000)
      })
      child.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.once('close', (code) => {
        clearTimeout(timer)
        reject(
          new Error(stderr.trim() || `Claude Code exited with code ${String(code)}.`),
        )
      })
      createInterface({ input: child.stdout }).on('line', (line) => {
        let message: {
          type?: string
          response?: {
            subtype?: string
            request_id?: string
            error?: string
            response?: GetUsageResponse
          }
        }
        try {
          message = JSON.parse(line)
        } catch {
          return
        }
        if (message.type !== 'control_response') return
        if (message.response?.request_id !== requestId) return
        clearTimeout(timer)
        if (message.response.subtype !== 'success')
          reject(new Error(message.response.error ?? 'Claude could not report usage.'))
        else resolve(message.response.response ?? {})
      })
      child.stdin.write(
        `${JSON.stringify({ type: 'control_request', request_id: requestId, request: { subtype: 'get_usage' } })}\n`,
      )
    })
    return claudeUsageWindows(response)
  } finally {
    child.stdin.end()
    child.kill()
  }
}
