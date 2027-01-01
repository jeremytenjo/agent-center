import type { createAgentRunner } from '../../agentRunner/agentRunner'
import type { createConversationRunner } from '../../conversationRunner/conversationRunner'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readdir, lstat } from 'node:fs/promises'
import { digest, directoryFor } from '../utils/supervisorSocket/supervisorSocket'

export const methods = [
  'launch',
  'reconcile',
  'inspect',
  'send',
  'inspectFeature',
  'respondToApproval',
  'answerQuestion',
  'sendFeature',
  'stopAgent',
  'readAgentHistory',
  'featureAgentBusy',
  'setModel',
  'deleteAgent',
  'conversationInspect',
  'conversationSend',
  'conversationContinueQueued',
  'conversationStop',
  'conversationRename',
  'conversationInbox',
  'conversationDelete',
  'conversationAnswerQuestion',
  'conversationRespondApproval',
  'conversationAttention',
  'messageQueue',
] as const

export type Method = (typeof methods)[number]

export type Runner = ReturnType<typeof createAgentRunner>

export type Supervisor = {
  [K in Exclude<keyof Runner, 'close'>]: (
    ...args: Parameters<Runner[K]>
  ) => Promise<Awaited<ReturnType<Runner[K]>>>
} & { close: () => void }

export type ConversationRunner = ReturnType<typeof createConversationRunner>

export type Request = {
  method: Method | 'ping' | 'restart' | 'stamp' | 'bridge'
  args?: Record<string, unknown>
}

/**
 * Identifies the code and settings environment a supervisor runs with. A
 * supervisor outlives app restarts, so the server compares its own stamp with
 * the running one and recycles an idle supervisor that was started from older
 * code or without the current settings roots.
 */
const sourceRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

/**
 * Endpoints each running app or dev server sets for itself. Two servers for the
 * same repository (the desktop app and an Agent Center preview of it) always
 * differ here, so these never mark a supervisor outdated; otherwise each server
 * would restart the other's supervisor and drop its in-flight requests.
 * A supervisor whose browser bridge has gone away is replaced separately.
 */
const instanceEnvKeys = new Set([
  'AGENT_CENTER_URL',
  'AGENT_CENTER_BROWSER_CONTROL_URL',
  'AGENT_CENTER_BROWSER_CONTROL_TOKEN',
  'AGENT_CENTER_INSPECTOR_URL',
  'AGENT_CENTER_INSPECTOR_PRELOAD',
])

export async function runtimeStamp(props: {
  command?: string
  dshCommand?: string
}): Promise<string> {
  const entries = await readdir(sourceRoot, { recursive: true, withFileTypes: true })
  const files = await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const path = join(entry.parentPath, entry.name)
        const info = await lstat(path).catch(() => null)
        return info ? `${relative(sourceRoot, path)}:${info.mtimeMs}:${info.size}` : ''
      }),
  )
  const env = Object.entries(process.env)
    .filter(
      ([key]) =>
        (key.startsWith('AGENT_CENTER_') || key.startsWith('AC_')) &&
        !instanceEnvKeys.has(key),
    )
    .sort(([a], [b]) => a.localeCompare(b))
  return digest(
    JSON.stringify({
      code: files.sort(),
      env,
      command: props.command ?? '',
      dshCommand: props.dshCommand ?? '',
    }),
  )
}

export const ownerFor = (root: string): string => join(directoryFor(root), 'owner.json')
