import { realpath } from 'node:fs/promises'

import {
  createAgentConversationSummaryReader,
  getAgentConversation,
} from '../../../src/core/agents/agentConversations/agentConversations'
import type {
  PushAttention,
  PushConversation,
} from '../../../src/modules/phoneAccess/core/phonePushEvents/phonePushEvents'
import {
  ping,
  request,
} from '../../../src/server/agents/runtimeRecovery/utils/supervisorSocket/supervisorSocket'

/**
 * Where the push watcher reads conversations from: the conversation files
 * (turns that ended) and the project's agent supervisor, when one is running
 * (approvals and questions, which live only in its memory). Both are keyed by
 * the project's real path, as the project server resolves it. A project with
 * no supervisor has no running agent, so nothing waits there; the watcher
 * never starts one.
 */
export function createPhonePushSources() {
  const readers = new Map<
    string,
    ReturnType<typeof createAgentConversationSummaryReader>
  >()
  const rootOf = async (directory: string): Promise<string> =>
    realpath(directory).catch(() => directory)

  return {
    async readConversations(directory: string): Promise<PushConversation[]> {
      const root = await rootOf(directory)
      let reader = readers.get(root)
      if (!reader) {
        reader = createAgentConversationSummaryReader({ root })
        readers.set(root, reader)
      }
      const { summaries } = await reader.list()
      return summaries.map((summary) => ({
        id: summary.id,
        title: summary.title ?? summary.typeName,
        ...(summary.workingSince ? { workingSince: summary.workingSince } : {}),
        ...(summary.lastError ? { lastError: summary.lastError } : {}),
        ...(summary.lastActivityAt ? { lastActivityAt: summary.lastActivityAt } : {}),
        ...(summary.archivedAt ? { archivedAt: summary.archivedAt } : {}),
      }))
    },
    async readAttention(directory: string): Promise<PushAttention[]> {
      const root = await rootOf(directory)
      if (!(await ping({ root }))) return []
      // A supervisor from an older build does not know this read; it reports nothing.
      const value = (await request({
        root,
        method: 'conversationAttention',
        timeout: 5000,
      }).catch(() => null)) as { conversations?: PushAttention[] } | null
      return Array.isArray(value?.conversations) ? value.conversations : []
    },
    async readLastAgentText(
      directory: string,
      conversationId: string,
    ): Promise<string | undefined> {
      const conversation = await getAgentConversation({
        root: await rootOf(directory),
        id: conversationId,
      })
      return [...conversation.messages]
        .reverse()
        .find((message) => message.role === 'agent')?.text
    },
  }
}
