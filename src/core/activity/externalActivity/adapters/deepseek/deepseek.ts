import { join } from 'node:path'
import type { ExternalActivityAdapter } from '../../adapterContract'
import {
  blocks,
  commandInstalled,
  field,
  homePath,
  object,
  timestamp,
} from '../../utils/nativeValues'

const { path: home } = homePath({ value: process.env.DSH_HOME, fallback: '~/.dsh' })

export const deepseekAdapter: ExternalActivityAdapter = {
  version: 1,
  id: 'deepseek-harness',
  harness: 'deepseek-harness',
  internalRuntime: 'dsh',
  clients: [
    { id: 'cli', live: false, historical: true },
    { id: 'desktop', live: false, historical: true },
    { id: 'web', live: false, historical: true },
  ],
  limitations: [
    'Deferred v4 session log import. Client identity may be absent. No managed lifecycle hook for the installed runtime. Newer SQLite-native sessions require a verified reader.',
  ],
  detect: () => ({
    clients: [
      { id: 'cli', ...commandInstalled({ name: 'dsh' }) },
      {
        id: 'desktop',
        ...commandInstalled({
          name: 'deepseek-harness',
          application: 'DeepSeek Harness.app',
        }),
      },
      {
        id: 'web',
        installed: false,
        evidence:
          'The server can run from a checkout or SDK with no persistent installation marker.',
      },
    ],
  }),
  transcripts: [false, true].map((compressed) => ({
    directory: join(home, 'sessions'),
    depth: 3,
    compression: compressed ? 'zstd' : undefined,
    match: ({ relativePath }) =>
      /^[^/]+\/session-[\w-]+\/session\.v4\.jsonl(?:\.zstd)?$/.test(relativePath) &&
      relativePath.endsWith(compressed ? '.zstd' : '.jsonl'),
  })),
  parse: ({ record }) => {
    const { value: row } = object({ value: record })
    if (row.type === 'session' && row.version === 4) {
      const { at } = timestamp({ value: row.createdAt })
      return {
        identity: {
          id: field({ value: row.id }).value,
          cwd: typeof row.cwd === 'string' ? row.cwd : undefined,
          startedAt: at,
          excluded:
            row.isSeeded === true ||
            (typeof row.delegationDepth === 'number' && row.delegationDepth > 0),
        },
        records: at ? [{ type: 'conversation_started', at, id: 'start' }] : [],
      }
    }
    const { value: data } = object({ value: row.data })
    if (row.type === 'request/context')
      return {
        identity: {
          provider: field({ value: data.provider }).value,
          model: field({ value: data.model }).value,
        },
      }
    const { at } = timestamp({ value: row.time })
    if (!at || !Number.isSafeInteger(row.seq)) return {}
    const id = String(row.seq)
    if (row.type === 'turn/end') {
      const { value: reason } = object({ value: data.reason })
      if (reason.kind === 'error')
        return { records: [{ type: 'session_failed', at, id }] }
      if (reason.kind === 'aborted' || reason.kind === 'interrupted') {
        return { records: [{ type: 'session_interrupted', at, id, status: reason.kind }] }
      }
      if (
        reason.kind === 'completed' ||
        reason.kind === 'max-tokens' ||
        reason.kind === 'blocked'
      ) {
        return { records: [{ type: 'turn_completed', at, id, status: reason.kind }] }
      }
      return {}
    }
    if (row.type !== 'user/message' && row.type !== 'assistant/message') return {}
    const { value: message } = object({ value: data.message })
    const { text } = blocks({
      value: row.type === 'user/message' ? data.content : message.content,
      types: ['text'],
    })
    return {
      records: text
        ? [
            {
              type: row.type === 'user/message' ? 'user_message' : 'agent_response',
              at,
              text,
              id: field({ value: message.id ?? data.id }).value ?? id,
            },
          ]
        : [],
    }
  },
}
