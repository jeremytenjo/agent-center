import { join } from 'node:path'
import type { ExternalActivityAdapter } from '../../adapterContract'
import {
  commandInstalled,
  field,
  homePath,
  object,
  timestamp,
  vscodeExtension,
} from '../../utils/nativeValues'
import { nativeJsonlHook } from '../../utils/nativeJsonlHook'

const { path: home } = homePath({ value: process.env.CODEX_HOME, fallback: '~/.codex' })

export const codexAdapter: ExternalActivityAdapter = {
  version: 1,
  id: 'codex',
  harness: 'codex',
  internalRuntime: 'codex',
  clients: [
    { id: 'cli', live: true, historical: true },
    {
      id: 'vscode',
      live: false,
      historical: true,
      limitation:
        'Local rollout import. Hook delivery by the extension has not been runtime verified.',
    },
  ],
  limitations: [
    'Local rollout format is version-sensitive. Remote and ephemeral threads are excluded.',
  ],
  detect: () => ({
    clients: [
      { id: 'cli', ...commandInstalled({ name: 'codex' }) },
      { id: 'vscode', ...vscodeExtension({ prefix: 'openai.chatgpt' }) },
    ],
  }),
  transcripts: ['sessions', 'archived_sessions'].map((directory) => ({
    directory: join(home, directory),
    depth: directory === 'sessions' ? 4 : 1,
    match: ({ relativePath }) => /(?:^|\/)rollout-[\w.-]+\.jsonl$/.test(relativePath),
  })),
  parse: ({ record }) => {
    const { value: row } = object({ value: record })
    const { value: payload } = object({ value: row.payload })
    const { at } = timestamp({ value: row.timestamp })
    if (!at) return {}
    if (row.type === 'session_meta') {
      const { value: source } = object({ value: payload.source })
      const origin = String(payload.originator ?? '').toLowerCase()
      const client =
        /vscode|vs.code/.test(origin) || payload.source === 'vscode'
          ? 'vscode'
          : payload.source === 'cli' ||
              payload.source === 'exec' ||
              ['codex_cli_rs', 'codex_exec'].includes(origin)
            ? 'cli'
            : undefined
      return {
        identity: {
          id: field({ value: payload.id ?? payload.session_id }).value,
          cwd: typeof payload.cwd === 'string' ? payload.cwd : undefined,
          startedAt: timestamp({ value: payload.timestamp }).at ?? at,
          provider: field({ value: payload.model_provider }).value,
          client,
          excluded: Boolean(
            source.subagent ||
            (typeof payload.source === 'string' && /subagent|cloud/.test(payload.source)),
          ),
        },
        records: [{ type: 'conversation_started', at, id: 'start' }],
      }
    }
    if (row.type === 'turn_context')
      return { identity: { model: field({ value: payload.model }).value } }
    if (row.type === 'compacted') return { truncated: true }
    if (row.type !== 'event_msg') return {}
    if (payload.type === 'task_complete')
      return {
        records: [
          { type: 'turn_completed', at, id: field({ value: payload.turn_id }).value },
        ],
      }
    if (payload.type === 'turn_aborted')
      return {
        records: [
          {
            type: 'session_interrupted',
            at,
            id: field({ value: payload.turn_id }).value,
          },
        ],
      }
    if (payload.type !== 'user_message' && payload.type !== 'agent_message') return {}
    if (typeof payload.message !== 'string') return {}
    return {
      records: [
        {
          type: payload.type === 'user_message' ? 'user_message' : 'agent_response',
          at,
          id: field({ value: payload.client_id }).value,
          text: payload.message,
        },
      ],
    }
  },
  ...nativeJsonlHook({
    file: join(home, 'hooks.json'),
    events: ['UserPromptSubmit', 'Stop'],
  }),
}
