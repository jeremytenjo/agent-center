import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'

import { claudeEnv } from '../claudeAccounts/claudeAccounts'

/** What `discoverProviderModels` returns for each model. */
type DiscoveredModel = {
  id: string
  name: string
  description?: string
  efforts?: string[]
  defaultEffort?: string
}

type ClaudeCliModel = {
  value?: unknown
  resolvedModel?: unknown
  displayName?: unknown
  description?: unknown
  supportedEffortLevels?: unknown
}

const TIMEOUT_MS = 20_000

/**
 * The models the Claude Code CLI offers this account, in its own order. The
 * CLI lists them in its `initialize` reply; the "default" entry only points
 * at one of the others, and aliases resolve to the same model, so each model
 * appears once under its full id.
 */
export function claudeCliModels(data: ClaudeCliModel[]): DiscoveredModel[] {
  const seen = new Set<string>()
  const models: DiscoveredModel[] = []
  for (const raw of data) {
    if (raw.value === 'default') continue
    const id =
      typeof raw.resolvedModel === 'string' && raw.resolvedModel
        ? raw.resolvedModel
        : typeof raw.value === 'string'
          ? raw.value
          : ''
    if (!id || seen.has(id)) continue
    seen.add(id)
    const efforts = Array.isArray(raw.supportedEffortLevels)
      ? raw.supportedEffortLevels.filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        )
      : []
    const name =
      typeof raw.displayName === 'string' && raw.displayName.trim()
        ? raw.displayName.trim()
        : id
    models.push({
      id,
      name: name.startsWith('Claude ') ? name : `Claude ${name}`,
      ...(typeof raw.description === 'string' && raw.description.trim()
        ? { description: raw.description.trim() }
        : {}),
      ...(efforts.length ? { efforts } : {}),
      ...(efforts.includes('high') ? { defaultEffort: 'high' } : {}),
    })
  }
  return models
}

/**
 * Asks the Claude Code CLI which models it offers. Starting a session and
 * sending `initialize` sends no prompt, so it uses no tokens. It runs outside
 * any project with hooks off and saves no session.
 */
export async function discoverClaudeModels(props: {
  command: string
  configDir: string | null
}): Promise<DiscoveredModel[]> {
  const child = spawn(
    props.command,
    [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--settings',
      JSON.stringify({ disableAllHooks: true }),
      '--no-session-persistence',
    ],
    {
      cwd: tmpdir(),
      env: claudeEnv({ configDir: props.configDir }),
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  )
  let stderr = ''
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + String(chunk)).slice(-4000)
  })
  try {
    return await new Promise<DiscoveredModel[]>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Claude Code did not respond while loading models.')),
        TIMEOUT_MS,
      )
      const settle = (run: () => void) => {
        clearTimeout(timer)
        run()
      }
      child.on('error', (error) => settle(() => reject(error)))
      child.on('exit', (code) =>
        settle(() =>
          reject(
            new Error(stderr.trim() || `Claude Code exited with code ${String(code)}.`),
          ),
        ),
      )
      createInterface({ input: child.stdout }).on('line', (line) => {
        let message: {
          type?: string
          response?: {
            subtype?: string
            request_id?: string
            error?: string
            response?: { models?: unknown }
          }
        }
        try {
          message = JSON.parse(line) as typeof message
        } catch {
          return
        }
        const response = message.response
        if (message.type !== 'control_response' || response?.request_id !== 'models')
          return
        settle(() =>
          response.subtype === 'success'
            ? resolve(
                claudeCliModels(
                  Array.isArray(response.response?.models)
                    ? (response.response.models as ClaudeCliModel[])
                    : [],
                ),
              )
            : reject(new Error(response.error || 'Claude Code could not list models.')),
        )
      })
      child.stdin.write(
        `${JSON.stringify({
          type: 'control_request',
          request_id: 'models',
          request: { subtype: 'initialize' },
        })}\n`,
      )
    })
  } finally {
    child.kill()
  }
}
