import {
  activityEventSchema,
  type ActivityEvent,
  type DevelopmentSession,
} from '../../../../../schemas/activity.schema'
import { activityScopeKey } from '../../../conversationContext/conversationContext'
import { activityKey } from '../../../projectActivity/projectActivity'
import type { Database } from '../../activityStorage'

/** Whether an item's conversation is still present, given the conversations deleted from activity. */
export function deletedConversationFilter(props: {
  database: Database
  projectId: string
}): {
  exists: (item: { featureId?: string; conversationId?: string }) => boolean
} {
  const deleted = new Set(
    props.database
      .prepare(
        'SELECT feature_scope, conversation_id FROM activity_conversation_deletions WHERE project_id = ?',
      )
      .all(props.projectId)
      .map((row) =>
        activityScopeKey({
          featureId: String(row.feature_scope),
          conversationId: String(row.conversation_id),
        }),
      ),
  )
  const deletedExternal = new Set(
    [...deleted]
      .map((scope) => (JSON.parse(scope) as string[])[1])
      .filter((id) => id.startsWith('external:')),
  )
  return {
    exists: (item) =>
      !item.conversationId ||
      (!deletedExternal.has(item.conversationId) &&
        !deleted.has(
          activityScopeKey({
            featureId: item.featureId,
            conversationId: item.conversationId,
          }),
        )),
  }
}

export function writeSessions(props: {
  database: Database
  projectId: string
  sessions: readonly DevelopmentSession[]
}): void {
  const insert = props.database.prepare(`
        INSERT INTO activity_sessions (project_id, id, started_at, identity_json)
        VALUES (?, ?, ?, ?) ON CONFLICT(project_id, id) DO UPDATE SET
          identity_json = json_patch(excluded.identity_json, activity_sessions.identity_json)
        WHERE activity_sessions.identity_json <> excluded.identity_json
      `)
  props.sessions.forEach((session) =>
    insert.run(
      props.projectId,
      session.id,
      new Date(session.startedAt).toISOString(),
      JSON.stringify(session),
    ),
  )
}

export function writeEvents(props: {
  database: Database
  projectId: string
  origin: ActivityEvent['origin']
  events: readonly ReturnType<typeof activityEventSchema.parse>[]
}): { inserted: number } {
  const insert = props.database.prepare(`
      INSERT INTO activity_events
        (project_id, id, session_id, feature_id, agent_id, event_type, occurred_at, source, source_id, origin, event_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, source, source_id) DO UPDATE SET
        session_id = excluded.session_id, feature_id = excluded.feature_id, agent_id = excluded.agent_id,
        event_type = excluded.event_type, occurred_at = excluded.occurred_at,
        origin = excluded.origin, event_json = excluded.event_json
      WHERE activity_events.origin = 'historical' AND excluded.origin = 'live'
    `)
  let inserted = 0
  props.events.forEach((event) => {
    const id = activityKey({ parts: [props.projectId, event.source, event.sourceId] })
    inserted += Number(
      insert.run(
        props.projectId,
        id,
        event.sessionId ?? null,
        event.featureId ?? null,
        event.agentId ?? null,
        event.type,
        new Date(event.occurredAt).toISOString(),
        event.source,
        event.sourceId,
        props.origin,
        JSON.stringify(event),
      ).changes,
    )
  })
  return { inserted }
}
