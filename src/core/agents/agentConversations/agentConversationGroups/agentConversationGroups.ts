import { conversationsDirectory } from '../agentConversationStore/agentConversationStore'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  migrateAgentTypeId,
  type AgentConversation,
  type AgentType,
  MANAGER_AGENT_TYPE_ID,
} from '../../../../schemas/agentType.schema'
import { RELOCATED_CUSTOM_MANAGER_TYPE_ID } from '../../agentTypes/agentTypeStore/agentTypeStore'
import type { AgentConversationSummary } from '../agentConversations'

export type AgentConversationGroup = {
  typeId: string
  typeName: string
  archived: boolean
  conversations: AgentConversationSummary[]
}

/**
 * Used by the type store to refuse deleting a type while any conversation
 * references it. Parsing is forgiving: a file with a readable string typeId
 * still protects its type even when the rest of the file is invalid.
 */
export async function referencedAgentTypeIds(props: {
  root: string
}): Promise<Set<string>> {
  return new Set((await agentTypeConversationCounts(props)).keys())
}

/** How many of a root's conversations started from each agent type. */
export async function agentTypeConversationCounts(props: {
  root: string
}): Promise<Map<string, number>> {
  const directory = conversationsDirectory(props)
  const counts = new Map<string, number>()
  let entries: string[]
  try {
    entries = await readdir(directory)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return counts
    throw error
  }
  for (const entry of entries.filter((name) => name.endsWith('.json'))) {
    try {
      const raw = await readFile(join(directory, entry), 'utf8')
      const parsed: unknown = JSON.parse(raw)
      const typeId = (parsed as { typeId?: unknown } | null)?.typeId
      if (typeof typeId === 'string' && typeId) {
        const id = migrateAgentTypeId(typeId)
        counts.set(id, (counts.get(id) ?? 0) + 1)
      }
    } catch {
      // An unreadable file cannot name a type; leave it in place.
    }
  }
  return counts
}

export function summarizeAgentConversation(props: {
  conversation: AgentConversation
}): AgentConversationSummary {
  const { conversation } = props
  return {
    id: conversation.id,
    typeId: conversation.typeId,
    typeName: conversation.typeName,
    ...(conversation.typeBuiltIn ? { typeBuiltIn: true } : {}),
    ...(conversation.title ? { title: conversation.title } : {}),
    modelId: conversation.modelId,
    effort: conversation.effort,
    ...(conversation.workspaceId ? { workspaceId: conversation.workspaceId } : {}),
    ...(conversation.workspaceBranch
      ? { workspaceBranch: conversation.workspaceBranch }
      : {}),
    ...(conversation.subject ? { subject: conversation.subject } : {}),
    messageCount: conversation.messages.length,
    ...(conversation.workingSince ? { workingSince: conversation.workingSince } : {}),
    ...(conversation.lastError ? { lastError: conversation.lastError } : {}),
    ...(conversation.lastActivityAt
      ? { lastActivityAt: conversation.lastActivityAt }
      : {}),
    ...(conversation.unread ? { unread: conversation.unread } : {}),
    ...(conversation.pinnedAt ? { pinnedAt: conversation.pinnedAt } : {}),
    ...(conversation.archivedAt ? { archivedAt: conversation.archivedAt } : {}),
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
  }
}

/**
 * Groups conversations by the type they were started from. Archived types keep
 * their conversations visible, and a conversation whose type was removed still
 * appears under its snapshot name so no conversation is orphaned in the UI.
 */
export function groupAgentConversationsByType(props: {
  types: AgentType[]
  conversations: AgentConversation[]
}): AgentConversationGroup[] {
  return groupAgentConversationSummaries({
    types: props.types,
    summaries: props.conversations.map((conversation) =>
      summarizeAgentConversation({ conversation }),
    ),
  })
}

/**
 * A conversation started from a custom type that used the `manager` id before
 * the built-in Manager existed has no `typeBuiltIn` snapshot. It belongs with
 * the relocated custom type (or, if that is gone, its own legacy group), never
 * under the built-in Manager. This is presentation only: the conversation's
 * snapshot and capabilities are unchanged.
 */
const LEGACY_MANAGER_GROUP_ID = 'legacy-manager'

const groupKeyFor = (props: {
  summary: AgentConversationSummary
  groups: Map<string, AgentConversationGroup>
}): string => {
  const { summary } = props
  if (summary.typeId !== MANAGER_AGENT_TYPE_ID || summary.typeBuiltIn)
    return summary.typeId
  return props.groups.has(RELOCATED_CUSTOM_MANAGER_TYPE_ID)
    ? RELOCATED_CUSTOM_MANAGER_TYPE_ID
    : LEGACY_MANAGER_GROUP_ID
}

export function groupAgentConversationSummaries(props: {
  types: AgentType[]
  summaries: AgentConversationSummary[]
}): AgentConversationGroup[] {
  const groups = new Map<string, AgentConversationGroup>()
  for (const type of props.types) {
    if (type.requiresFeature) continue
    groups.set(type.id, {
      typeId: type.id,
      typeName: type.name,
      archived: Boolean(type.archivedAt),
      conversations: [],
    })
  }
  for (const summary of props.summaries) {
    const key = groupKeyFor({ summary, groups })
    const group = groups.get(key) ?? {
      typeId: key,
      typeName: summary.typeName,
      archived: true,
      conversations: [],
    }
    group.conversations.push(summary)
    groups.set(key, group)
  }
  return [...groups.values()].filter((group) => group.conversations.length > 0)
}
