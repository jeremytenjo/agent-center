import { join } from 'node:path'
import type { ExternalActivityAdapter } from '../../adapterContract'
import {
  commandInstalled,
  field,
  homePath,
  object,
  timestamp,
} from '../../utils/nativeValues'

const { path: home } = homePath({ fallback: '~/.gemini' })

export const antigravityAdapter: ExternalActivityAdapter = {
  version: 1,
  id: 'antigravity',
  harness: 'antigravity',
  clients: [
    {
      id: 'ide',
      live: true,
      historical: true,
      limitation:
        'Use a hook or explicit session binding to authorize transcript workspace.',
    },
    {
      id: 'cli',
      live: true,
      historical: true,
      limitation:
        'Use a hook or explicit session binding to authorize transcript workspace.',
    },
  ],
  limitations: [
    'Some releases omit planner response text. Missing text cannot be recovered from the transcript.',
  ],
  requiresBinding: true,
  sourceSessionId: ({ path }) => ({
    id: /\/([\w-]+)\/\.system_generated\/logs\/transcript\.jsonl$/.exec(
      path.replaceAll('\\', '/'),
    )?.[1],
  }),
  detect: () => ({
    clients: [
      {
        id: 'ide',
        ...commandInstalled({ name: 'antigravity', application: 'Antigravity.app' }),
      },
      { id: 'cli', ...commandInstalled({ name: 'agy' }) },
    ],
  }),
  transcripts: ['antigravity', 'antigravity-ide', 'antigravity-cli'].map((directory) => ({
    directory: join(home, directory, 'brain'),
    depth: 4,
    match: ({ relativePath }) =>
      /^[\w-]+\/\.system_generated\/logs\/transcript\.jsonl$/.test(relativePath),
  })),
  parse: ({ record }) => {
    const { value: row } = object({ value: record })
    const { at } = timestamp({ value: row.created_at })
    if (!at) return {}
    const id = Number.isSafeInteger(row.step_index) ? String(row.step_index) : undefined
    const truncated =
      Array.isArray(row.truncated_fields) && row.truncated_fields.includes('content')
    if (row.type !== 'USER_INPUT' && row.type !== 'PLANNER_RESPONSE') return {}
    return {
      identity: { model: field({ value: row.model }).value },
      truncated: truncated || (row.type === 'PLANNER_RESPONSE' && !row.content),
      records:
        typeof row.content === 'string'
          ? [
              {
                type: row.type === 'USER_INPUT' ? 'user_message' : 'agent_response',
                at,
                text: row.content,
                id,
              },
            ]
          : [],
    }
  },
  hook: {
    file: join(home, 'config', 'hooks.json'),
    events: ['Stop'],
    namespace: 'agent-center-development-activity',
    response: '{"decision":"stop"}',
    read: ({ input }) => {
      const { value: row } = object({ value: input })
      const sessionId = field({ value: row.conversationId }).value
      if (
        row.hookEventName !== 'Stop' ||
        !sessionId ||
        typeof row.cwd !== 'string' ||
        typeof row.transcriptPath !== 'string' ||
        !Array.isArray(row.workspacePaths) ||
        !row.workspacePaths.every((path) => typeof path === 'string') ||
        !row.transcriptPath
          .replaceAll('\\', '/')
          .endsWith(`/${sessionId}/.system_generated/logs/transcript.jsonl`)
      )
        return {}
      const path = homePath({
        value: row.transcriptPath,
        fallback: row.transcriptPath,
      }).path
      const status = [
        'ERROR',
        'USER_CANCELED',
        'NO_TOOL_CALL',
        'MAX_INVOCATIONS',
        'MAX_TOKEN_BUDGET_EXCEEDED',
      ].find((item) => item === row.terminationReason)
      return {
        delivery: {
          sessionId,
          cwd: row.cwd,
          path,
          workspaces: row.workspacePaths as string[],
          identity: {
            client: /\/antigravity-cli\//.test(path) ? 'cli' : 'ide',
            model: field({ value: row.modelName }).value,
          },
          outcome:
            Number.isSafeInteger(row.executionNum) && status
              ? {
                  type:
                    status === 'ERROR'
                      ? 'session_failed'
                      : status === 'USER_CANCELED'
                        ? 'session_interrupted'
                        : 'turn_completed',
                  at: new Date().toISOString(),
                  id: `execution-${row.executionNum}`,
                  status,
                }
              : undefined,
        },
      }
    },
  },
}
