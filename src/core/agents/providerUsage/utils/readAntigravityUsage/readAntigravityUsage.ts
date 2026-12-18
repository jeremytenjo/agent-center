import { spawn } from 'node:child_process'

import type { UsageWindow } from '../../../claudeAccounts/claudeUsage'

type AntigravityUsageBucket = {
  id?: unknown
  name?: unknown
  window?: unknown
  remaining_fraction?: unknown
  reset_time?: unknown
}

type AntigravityUsageGroup = {
  name?: unknown
  buckets?: unknown
}

type AntigravityUsageResponse = {
  status?: unknown
  command?: {
    name?: unknown
    data?: {
      groups?: unknown
    }
  }
}

function windowMinutes(props: { window: unknown }): { minutes: number | null } {
  if (typeof props.window !== 'string') return { minutes: null }
  const normalized = props.window.trim().toLowerCase()
  if (normalized === 'weekly') return { minutes: 7 * 24 * 60 }
  const hours = /^(\d+)h$/.exec(normalized)
  if (hours) return { minutes: Number(hours[1]) * 60 }
  const days = /^(\d+)d$/.exec(normalized)
  if (days) return { minutes: Number(days[1]) * 24 * 60 }
  const mins = /^(\d+)m$/.exec(normalized)
  if (mins) return { minutes: Number(mins[1]) }
  return { minutes: null }
}

function isGeminiGroup(props: { group: AntigravityUsageGroup }): boolean {
  if (typeof props.group.name === 'string' && /gemini/i.test(props.group.name))
    return true
  if (Array.isArray(props.group.buckets)) {
    return props.group.buckets.some(
      (bucket) =>
        bucket &&
        typeof bucket === 'object' &&
        typeof (bucket as AntigravityUsageBucket).id === 'string' &&
        /^gemini/i.test((bucket as AntigravityUsageBucket).id as string),
    )
  }
  return false
}

/**
 * Parses `agy usage --json` output into normalized usage windows (5-hour and
 * weekly). Defaults to the Gemini Models quota group unless a non-Gemini model
 * is specifically requested.
 */
export function parseAntigravityUsage(props: { output: string; model?: string }): {
  windows: UsageWindow[]
} {
  let parsed: AntigravityUsageResponse
  try {
    parsed = JSON.parse(props.output.trim()) as AntigravityUsageResponse
  } catch {
    throw new Error('Antigravity returned invalid usage JSON.')
  }
  const rawGroups = parsed.command?.data?.groups
  if (!Array.isArray(rawGroups) || !rawGroups.length)
    throw new Error('No Antigravity usage limits are available for this account.')
  const groups = rawGroups.filter(
    (item): item is AntigravityUsageGroup => Boolean(item) && typeof item === 'object',
  )
  const preferNonGemini =
    Boolean(props.model) && !/gemini|orchestrator/i.test(props.model ?? '')
  const group =
    (preferNonGemini
      ? groups.find((candidate) => !isGeminiGroup({ group: candidate }))
      : groups.find((candidate) => isGeminiGroup({ group: candidate }))) ?? groups[0]
  const rawBuckets = Array.isArray(group?.buckets) ? group.buckets : []
  const windows: UsageWindow[] = []
  rawBuckets.forEach((raw) => {
    if (!raw || typeof raw !== 'object') return
    const bucket = raw as AntigravityUsageBucket
    const { minutes } = windowMinutes({ window: bucket.window })
    if (minutes === null || minutes <= 0) return
    if (
      typeof bucket.remaining_fraction !== 'number' ||
      !Number.isFinite(bucket.remaining_fraction)
    )
      return
    const usedPercent = Math.min(
      100,
      Math.max(0, Math.round((1 - bucket.remaining_fraction) * 10_000) / 100),
    )
    const parsedReset =
      typeof bucket.reset_time === 'string' && bucket.reset_time.trim()
        ? Date.parse(bucket.reset_time)
        : Number.NaN
    const resetsAt =
      Number.isFinite(parsedReset) && parsedReset > 0
        ? Math.round(parsedReset / 1000)
        : null
    windows.push({ minutes, usedPercent, resetsAt })
  })
  if (!windows.length) throw new Error('Antigravity returned no usage limits.')
  windows.sort((a, b) => a.minutes - b.minutes)
  return { windows }
}

/** Reads account quota limits from the Antigravity CLI (`agy usage --json`). */
export async function readAntigravityUsage(props: {
  command: string
  cwd: string
  env: NodeJS.ProcessEnv
  model?: string
  timeoutMs?: number
}): Promise<{ windows: UsageWindow[] }> {
  const child = spawn(props.command, ['usage', '--json'], {
    cwd: props.cwd,
    env: props.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Antigravity took too long to report usage.')),
        props.timeoutMs ?? 15_000,
      )
      let output = ''
      let stderr = ''
      child.stdout.on('data', (chunk: Buffer) => {
        output += String(chunk)
      })
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + String(chunk)).slice(-2000)
      })
      child.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.once('close', (code) => {
        clearTimeout(timer)
        if (code === 0 && output.trim()) resolve(output)
        else
          reject(
            new Error(stderr.trim() || `Antigravity exited with code ${String(code)}.`),
          )
      })
    })
    return parseAntigravityUsage({ output: stdout, model: props.model })
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
  }
}
