import type { DatabaseSync } from 'node:sqlite'

import {
  preservedActivityMessageSchema,
  type ActivityCoverage,
  type ActivityEvent,
  type PreservedActivityMessage,
} from '../../../schemas/activity.schema'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { readPendingActivityContext } from '../activitySpool/activityIntakeDiagnostics/activityIntakeDiagnostics'
import type { ActivityProject } from '../projectActivity/projectActivity'

export type ConversationScope = { featureId?: string; conversationId: string }

export function activityScopeKey(props: ConversationScope): string {
  return JSON.stringify([props.featureId ?? '', props.conversationId])
}

export function redactActivityText(props: { text: string }): { text: string } {
  // Keep only conversational text. Match common credential forms in pasted text
  // as well as the attachment paths the feature runner appends for the runtime.
  const text = props.text
    .slice(0, 42_000)
    .replace(/^Attached file [^\n]*: (?:\/|[a-z]:\\)[^\n]*$/gim, '[Attachment]')
    .replace(
      /-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\n]*PRIVATE KEY-----|$)/g,
      '[Redacted private key]',
    )
    .replace(/\b(?:bearer|basic)\s+[a-z0-9._~+/=-]{8,}/gi, '[Redacted authorization]')
    .replace(
      /\b(?:sk-[a-z0-9_-]{12,}|gh[pousr]_[a-z0-9_]{12,}|github_pat_[a-z0-9_]{12,}|AKIA[A-Z0-9]{16})\b/gi,
      '[Redacted credential]',
    )
    .replace(
      /\b(?:[a-z_][\w.-]*(?:key|token|secret|password|credential|authorization)[\w.-]*|token|password|secret)\s*["']?\s*[:=]\s*(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)(?:[^\S\n]*)/gi,
      '[Redacted credential]',
    )
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1[Redacted credentials]@')
    .slice(0, 40_000)
  return { text }
}

export function normalizeActivityMessage(
  props: Omit<PreservedActivityMessage, 'text'> & { text: string },
): { message?: PreservedActivityMessage } {
  const { text } = redactActivityText({ text: props.text })
  const parsed = preservedActivityMessageSchema.safeParse({
    featureId: props.featureId,
    conversationId: props.conversationId,
    source: props.source,
    sourceId: props.sourceId,
    messageId: props.messageId,
    occurredAt: props.occurredAt,
    ordinal: props.ordinal,
    role: props.role,
    sessionId: props.sessionId,
    text: text.trim() ? text : '',
  })
  return { message: parsed.success ? parsed.data : undefined }
}

export function writeActivityContext(props: {
  database: DatabaseSync
  projectId: string
  origin: ActivityEvent['origin']
  messages?: readonly PreservedActivityMessage[]
  coverage?: readonly ActivityCoverage[]
}): void {
  if (props.messages?.length) {
    const insert = props.database.prepare(`
      INSERT INTO activity_messages
      (project_id, feature_scope, conversation_id, source, source_id, message_id, occurred_at, sort_at, ordinal, role, text, origin, session_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, source, source_id) DO UPDATE SET
        origin = excluded.origin, session_id = COALESCE(excluded.session_id, activity_messages.session_id)
      WHERE (activity_messages.origin = 'historical' AND excluded.origin = 'live')
        OR (activity_messages.session_id IS NULL AND excluded.session_id IS NOT NULL)
    `)
    props.messages.forEach((message) =>
      insert.run(
        props.projectId,
        message.featureId ?? '',
        message.conversationId,
        message.source,
        message.sourceId,
        message.messageId,
        message.occurredAt,
        new Date(message.occurredAt).toISOString(),
        message.ordinal ?? null,
        message.role,
        message.text,
        props.origin,
        message.sessionId ?? null,
      ),
    )
  }
  if (props.coverage?.length) {
    const upsert = props.database.prepare(`
      INSERT INTO activity_coverage (project_id, feature_scope, conversation_id, source_key, source_status, reason, observed_start, title)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, feature_scope, conversation_id) DO UPDATE SET
        source_key = COALESCE(excluded.source_key, activity_coverage.source_key),
        source_status = CASE
          WHEN excluded.source_status = 'unknown' THEN activity_coverage.source_status
          WHEN excluded.source_status = 'available' AND activity_coverage.source_status = 'truncated' THEN 'truncated'
          ELSE excluded.source_status END,
        reason = CASE
          WHEN excluded.source_status = 'unknown' OR (excluded.source_status = 'available' AND activity_coverage.source_status = 'truncated')
          THEN activity_coverage.reason ELSE excluded.reason END,
        observed_start = MAX(excluded.observed_start, activity_coverage.observed_start),
        title = COALESCE(excluded.title, activity_coverage.title)
      WHERE activity_coverage.source_key IS NOT COALESCE(excluded.source_key, activity_coverage.source_key)
        OR activity_coverage.source_status != excluded.source_status
        OR excluded.observed_start > activity_coverage.observed_start
        OR (excluded.source_status != 'unknown' AND activity_coverage.reason IS NOT excluded.reason)
        OR (excluded.title IS NOT NULL AND activity_coverage.title IS NOT excluded.title)
    `)
    props.coverage.forEach((coverage) =>
      upsert.run(
        props.projectId,
        coverage.featureId ?? '',
        coverage.conversationId,
        coverage.sourceKey ?? null,
        coverage.sourceStatus,
        coverage.reason ?? null,
        coverage.observedStart ? 1 : 0,
        coverage.title ?? null,
      ),
    )
  }
}

export function purgeActivityContext(
  props: { database: DatabaseSync; projectId: string } & ConversationScope,
): void {
  props.database.exec('PRAGMA secure_delete = ON')
  const scope = [props.projectId, props.featureId ?? '', props.conversationId] as const
  props.database
    .prepare('INSERT OR IGNORE INTO activity_conversation_deletions VALUES (?, ?, ?)')
    .run(...scope)
  const external = Number(props.conversationId.startsWith('external:'))
  props.database
    .prepare(
      'DELETE FROM activity_messages WHERE project_id = ? AND (feature_scope = ? OR ?) AND conversation_id = ?',
    )
    .run(scope[0], scope[1], external, scope[2])
  props.database
    .prepare(
      'DELETE FROM activity_coverage WHERE project_id = ? AND (feature_scope = ? OR ?) AND conversation_id = ?',
    )
    .run(scope[0], scope[1], external, scope[2])
  props.database
    .prepare(`
    DELETE FROM activity_events WHERE project_id = ? AND (COALESCE(feature_id, '') = ? OR ?)
      AND json_extract(event_json, '$.conversationId') = ?
      AND event_type NOT IN ('approval_requested', 'approval_resolved')
  `)
    .run(scope[0], scope[1], external, scope[2])
  props.database
    .prepare(`
    DELETE FROM activity_git_links WHERE project_id = ? AND session_id IN (
      SELECT id FROM activity_sessions WHERE project_id = ?
      AND (COALESCE(json_extract(identity_json, '$.featureId'), '') = ? OR ?)
      AND json_extract(identity_json, '$.conversationId') = ?
    )
  `)
    .run(scope[0], scope[0], scope[1], external, scope[2])
  // Session identities and explicit approvals remain part of development history.
}

export type ConversationCompleteness = {
  status:
    | 'complete_observed_window'
    | 'partially_captured'
    | 'historically_reconstructed'
    | 'pending_reconciliation'
  sourceStatus: ActivityCoverage['sourceStatus']
  reason: string | null
  firstObservedAt: string | null
  lastObservedAt: string | null
  messageCount: number
  deleted: boolean
  pending: boolean
}

export function readConversationCompleteness(
  props: { project: ActivityProject } & ConversationScope,
): { completeness: ConversationCompleteness } {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const params = [
    props.project.projectId,
    props.featureId ?? '',
    props.conversationId,
  ] as const
  const row = database
    .prepare(`
    SELECT source_status, reason, observed_start FROM activity_coverage
    WHERE project_id = ? AND feature_scope = ? AND conversation_id = ?
  `)
    .get(...params)
  const deleted = Boolean(
    database
      .prepare(`
    SELECT 1 FROM activity_conversation_deletions WHERE project_id = ? AND (feature_scope = ? OR ?) AND conversation_id = ?
  `)
      .get(
        params[0],
        params[1],
        Number(props.conversationId.startsWith('external:')),
        params[2],
      ),
  )
  const span = database
    .prepare(`
    SELECT MIN(sort_at) AS first, MAX(sort_at) AS last, COUNT(*) AS count,
      MAX(origin = 'historical') AS historical, MAX(origin = 'live') AS live
    FROM activity_messages WHERE project_id = ? AND feature_scope = ? AND conversation_id = ?
  `)
    .get(...params)
  const sourceStatus = deleted
    ? 'missing'
    : ((row?.source_status as ActivityCoverage['sourceStatus'] | undefined) ?? 'unknown')
  const pending = !deleted && readPendingActivityContext(props).pending
  const status = deleted
    ? 'partially_captured'
    : pending ||
        !row ||
        row.reason === 'source-unreadable' ||
        row.reason === 'source-incomplete'
      ? 'pending_reconciliation'
      : span?.historical && !span.live
        ? 'historically_reconstructed'
        : row.observed_start
          ? 'complete_observed_window'
          : 'partially_captured'
  return {
    completeness: {
      status,
      sourceStatus,
      reason: deleted
        ? 'permanently-deleted'
        : pending
          ? 'intake-pending'
          : typeof row?.reason === 'string'
            ? row.reason
            : row?.observed_start
              ? null
              : 'capture-start-unknown',
      firstObservedAt: typeof span?.first === 'string' ? span.first : null,
      lastObservedAt: typeof span?.last === 'string' ? span.last : null,
      messageCount: Number(span?.count ?? 0),
      deleted,
      pending,
    },
  }
}

export function listConversationContext(
  props: {
    project: ActivityProject
    after?: { occurredAt: string; ordinal?: number; sourceId: string }
    limit?: number
  } & ConversationScope,
) {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const cursor = props.after
  const rows = database
    .prepare(`
    SELECT source, source_id, message_id, occurred_at, ordinal, role, text, origin, session_id
    FROM activity_messages
    WHERE project_id = ? AND feature_scope = ? AND conversation_id = ?
    ${cursor ? 'AND (sort_at, COALESCE(ordinal, -1), source_id) > (?, ?, ?)' : ''}
    ORDER BY sort_at, COALESCE(ordinal, -1), source_id LIMIT ?
  `)
    .all(
      props.project.projectId,
      props.featureId ?? '',
      props.conversationId,
      ...(cursor
        ? [
            new Date(cursor.occurredAt).toISOString(),
            cursor.ordinal ?? -1,
            cursor.sourceId,
          ]
        : []),
      Math.max(1, Math.min(500, Math.trunc(props.limit ?? 100))),
    )
  return {
    messages: rows.map((row) => ({
      source: String(row.source),
      sourceId: String(row.source_id),
      messageId: String(row.message_id),
      occurredAt: String(row.occurred_at),
      ordinal: row.ordinal === null ? undefined : Number(row.ordinal),
      role: row.role as PreservedActivityMessage['role'],
      text: String(row.text),
      origin: row.origin as ActivityEvent['origin'],
      sessionId: row.session_id === null ? undefined : String(row.session_id),
    })),
    ...readConversationCompleteness(props),
  }
}
