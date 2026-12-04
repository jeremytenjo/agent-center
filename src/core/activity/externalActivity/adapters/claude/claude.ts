import { join } from 'node:path'
import type { ExternalActivityAdapter, NativeRecord } from '../../adapterContract'
import {
  blocks,
  commandInstalled,
  field,
  homePath,
  object,
  timestamp,
  vscodeExtension,
} from '../../utils/nativeValues'
import { nativeJsonlHook } from '../../utils/nativeJsonlHook'

const { path: home } = homePath({
  value: process.env.CLAUDE_CONFIG_DIR,
  fallback: '~/.claude',
})

export const claudeAdapter: ExternalActivityAdapter = {
  version: 1,
  id: 'claude-code',
  harness: 'claude-code',
  internalRuntime: 'claude',
  defaultProvider: 'anthropic',
  clients: [
    { id: 'cli', live: true, historical: true },
    {
      id: 'vscode',
      live: false,
      historical: true,
      limitation:
        'Local extension transcript import. Global hook delivery needs independent runtime verification.',
    },
  ],
  detect: () => ({
    clients: [
      { id: 'cli', ...commandInstalled({ name: 'claude' }) },
      { id: 'vscode', ...vscodeExtension({ prefix: 'anthropic.claude-code' }) },
    ],
  }),
  transcripts: [
    {
      directory: join(home, 'projects'),
      depth: 2,
      match: ({ relativePath }) => /^[^/]+\/[\w-]+\.jsonl$/.test(relativePath),
    },
  ],
  parse: ({ record }) => {
    const { value: row } = object({ value: record })
    const { value: message } = object({ value: row.message })
    const { at } = timestamp({ value: row.timestamp })
    const sessionId = field({ value: row.sessionId }).value
    if (sessionId && (row.type === 'ai-title' || row.type === 'custom-title')) {
      const title = field({
        value: row.type === 'custom-title' ? row.customTitle : row.aiTitle,
      }).value?.trim()
      return title
        ? {
            identity: {
              id: sessionId,
              title: title.slice(0, 120),
              customTitle: row.type === 'custom-title',
            },
          }
        : {}
    }
    if (!sessionId || !at || row.isSidechain || row.isMeta) return {}
    const entrypoint = String(row.entrypoint ?? '')
    const identity = {
      id: sessionId,
      cwd: typeof row.cwd === 'string' ? row.cwd : undefined,
      startedAt: at,
      client: /vscode|claude-vscode/.test(entrypoint)
        ? 'vscode'
        : ['cli', 'sdk-cli'].includes(entrypoint)
          ? 'cli'
          : undefined,
      model: field({ value: message.model ?? row.requestedModel }).value,
    }
    if (row.type !== 'user' && row.type !== 'assistant') return {}
    const { text } = blocks({ value: message.content, types: ['text'] })
    const id = field({ value: row.uuid }).value
    const records: NativeRecord[] = []
    if (
      text &&
      message.role === row.type &&
      !/^\s*<(?:local-command-|command-|system-reminder|task-notification)/.test(text)
    ) {
      records.push({
        type: row.type === 'user' ? 'user_message' : 'agent_response',
        at,
        id,
        text,
      })
    }
    if (row.type === 'assistant' && Array.isArray(message.content)) {
      message.content.slice(0, 100).forEach((block) => {
        const { value } = object({ value: block })
        if (
          value.type !== 'tool_use' ||
          !['Edit', 'Write', 'MultiEdit'].includes(String(value.name))
        )
          return
        const { value: input } = object({ value: value.input })
        if (typeof input.file_path === 'string')
          records.push({
            type: 'tool_activity',
            at,
            id: field({ value: value.id }).value,
            path: input.file_path,
            status: 'edit-requested',
          })
      })
    }
    return { identity, records }
  },
  ...nativeJsonlHook({
    file: join(home, 'settings.json'),
    events: ['UserPromptSubmit', 'Stop', 'PreCompact', 'SessionEnd'],
    async: true,
  }),
}
