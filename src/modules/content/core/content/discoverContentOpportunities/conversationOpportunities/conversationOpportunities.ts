import { type Opportunity, storeOpportunity } from '../opportunityStore/opportunityStore'
import type { DatabaseSync } from 'node:sqlite'
import type { ActivityProject } from '../../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../../core/database/databaseConnection/databaseConnection'
import {
  type ConversationOutcome,
  titleFromMessage,
  shortTitle,
  conversationWindowDays,
  conversationSources,
  isSmallChangeTitle,
} from '../opportunitySignals/opportunitySignals'

export type TrackedConversation = {
  conversationId: string
  featureId?: string
  source: string
  sourceLabel: string
  title?: string
  messages: number
  lastActivityAt: string
  outcome: ConversationOutcome
  opportunity?: { id: string; status: Opportunity['status'] }
}

export function evaluateConversation(props: {
  database: DatabaseSync
  projectId: string
  featureScope: string
  conversationId: string
}): Omit<TrackedConversation, 'opportunity'> | undefined {
  const scope = [props.projectId, props.featureScope, props.conversationId] as const
  const summary = props.database
    .prepare(`
    SELECT count(*) AS total, sum(role = 'user') AS users, sum(role = 'agent') AS agents,
      max(sort_at) AS last, min(source) AS source
    FROM activity_messages WHERE project_id = ? AND feature_scope = ? AND conversation_id = ?
  `)
    .get(...scope)
  if (!summary || !Number(summary.total)) return undefined
  const stored = props.database
    .prepare(
      'SELECT title FROM activity_coverage WHERE project_id = ? AND feature_scope = ? AND conversation_id = ?',
    )
    .get(...scope)?.title
  const raw = stored
    ? String(stored)
    : props.database
        .prepare(`
    SELECT text FROM activity_messages
    WHERE project_id = ? AND feature_scope = ? AND conversation_id = ? AND role = 'user'
    ORDER BY sort_at, COALESCE(ordinal, -1), source_id LIMIT 5
  `)
        .all(...scope)
        .map((row) => titleFromMessage({ text: String(row.text) }))
        .find(Boolean)
  const title = raw ? shortTitle({ text: raw }) : undefined
  const source = String(summary.source)
  const lastActivityAt = String(summary.last ?? '')
  const since = new Date(Date.now() - conversationWindowDays * 86_400_000).toISOString()
  return {
    conversationId: props.conversationId,
    ...(props.featureScope ? { featureId: props.featureScope } : {}),
    source,
    sourceLabel: conversationSources[source] ?? 'Agent conversation',
    ...(title ? { title } : {}),
    messages: Number(summary.total),
    lastActivityAt,
    outcome: !title
      ? 'untitled'
      : !Number(summary.users) || !Number(summary.agents)
        ? 'no-reply'
        : lastActivityAt < since
          ? 'stale'
          : isSmallChangeTitle({ title })
            ? 'small-change'
            : 'opportunity',
  }
}

export function discoverConversation(props: {
  database: DatabaseSync
  project: ActivityProject
  contextKey: string
}) {
  const scoped = props.contextKey.slice('conversation:'.length)
  const separator = scoped.indexOf(':')
  const featureScope = separator < 0 ? '' : scoped.slice(0, separator)
  const conversationId = separator < 0 ? scoped : scoped.slice(separator + 1)
  const conversation = conversationId
    ? evaluateConversation({
        database: props.database,
        projectId: props.project.projectId,
        featureScope,
        conversationId,
      })
    : undefined
  if (conversation?.outcome !== 'opportunity' || !conversation.title)
    return storeOpportunity({
      project: props.project,
      database: props.database,
      contextKey: props.contextKey,
    })
  const total = conversation.messages
  const reply = props.database
    .prepare(`
      SELECT text FROM activity_messages
      WHERE project_id = ? AND feature_scope = ? AND conversation_id = ? AND role = 'agent'
      ORDER BY sort_at DESC, COALESCE(ordinal, -1) DESC, source_id DESC LIMIT 1
    `)
    .get(props.project.projectId, featureScope, conversationId)?.text
  const response = reply && titleFromMessage({ text: String(reply) })
  return storeOpportunity({
    project: props.project,
    database: props.database,
    contextKey: props.contextKey,
    featureId: featureScope || undefined,
    details: {
      title: conversation.title,
      angle: 'Explain what this conversation set out to change and what came of it.',
      reasons: [
        `${conversation.sourceLabel} with ${total} ${total === 1 ? 'message' : 'messages'}`,
      ],
      limitations: [
        'Based on a conversation title and its messages. No verified outcome is linked.',
      ],
      formats: ['development-update', 'x-post', 'article'],
      recordIds: [],
      milestones: [],
      conversation: {
        id: conversationId,
        ...(featureScope ? { featureId: featureScope } : {}),
        source: conversation.source,
      },
      brief: {
        title: conversation.title,
        summary: response
          ? 'Agent response: ' + shortTitle({ text: response })
          : 'This conversation identifies a topic. Its outcome needs confirmation.',
        angle:
          'Confirm what came out of the conversation before turning it into a story.',
        source: 'Conversation',
        verification: 'unconfirmed',
        merge: 'unconfirmed',
        topicOnly: true,
      },
    },
    priority: 0,
    sourceVersions: [String(total)],
  })
}

/**
 * Every conversation the project tracks, newest first, with how discovery
 * treats it. Pages hold 30 conversations.
 */
export function listTrackedConversations(props: {
  project: ActivityProject
  offset?: number
}): { conversations: TrackedConversation[]; nextOffset?: number } {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const offset = props.offset ?? 0
  const rows = database
    .prepare(`
    SELECT feature_scope, conversation_id FROM activity_messages WHERE project_id = ?
    GROUP BY feature_scope, conversation_id
    ORDER BY max(sort_at) DESC, conversation_id LIMIT 31 OFFSET ?
  `)
    .all(props.project.projectId, offset)
  const opportunity = database.prepare(`
    SELECT id, status FROM content_opportunities
    WHERE project_id = ? AND context_key = ? AND fingerprint <> ''
  `)
  const conversations = rows.slice(0, 30).flatMap((row) => {
    const featureScope = String(row.feature_scope)
    const conversationId = String(row.conversation_id)
    const conversation = evaluateConversation({
      database,
      projectId: props.project.projectId,
      featureScope,
      conversationId,
    })
    if (!conversation) return []
    const found = opportunity.get(
      props.project.projectId,
      'conversation:' + featureScope + ':' + conversationId,
    )
    return [
      {
        ...conversation,
        ...(found
          ? {
              opportunity: {
                id: String(found.id),
                status: found.status as Opportunity['status'],
              },
            }
          : {}),
      },
    ]
  })
  return { conversations, nextOffset: rows.length > 30 ? offset + 30 : undefined }
}
