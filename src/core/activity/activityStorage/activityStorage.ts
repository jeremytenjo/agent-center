import type { SQLInputValue } from 'node:sqlite'

import {
  activityEventSchema,
  developmentSessionSchema,
  type ActivityEvent,
  type ActivityEventInput,
  type ActivityEventType,
  type DevelopmentSession,
} from '../../../schemas/activity.schema'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { runTransaction } from '../../database/runTransaction/runTransaction'
import { activityKey, type ActivityProject } from '../projectActivity/projectActivity'

export type ActivityCheckpoint = { processor: string; sourceKey: string; cursor: string }

export function ingestActivity(props: {
  project: ActivityProject
  origin: ActivityEvent['origin']
  events: readonly ActivityEventInput[]
  sessions?: readonly DevelopmentSession[]
  checkpoint?: ActivityCheckpoint
}): { inserted: number } {
  if (!props.events.length && !props.sessions?.length && !props.checkpoint)
    return { inserted: 0 }
  const events = props.events.map((event) => activityEventSchema.parse(event))
  const sessions = props.sessions?.map((session) =>
    developmentSessionSchema.parse(session),
  )
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  return runTransaction({
    database,
    run: () => {
      database
        .prepare(`
      INSERT INTO activity_projects (id, repository_root) VALUES (?, ?) ON CONFLICT(id) DO NOTHING
    `)
        .run(props.project.projectId, props.project.repositoryRoot)
      if (sessions?.length) {
        const insert = database.prepare(`
        INSERT INTO activity_sessions (project_id, id, started_at, identity_json)
        VALUES (?, ?, ?, ?) ON CONFLICT(project_id, id) DO UPDATE SET
          identity_json = json_patch(excluded.identity_json, activity_sessions.identity_json)
        WHERE activity_sessions.identity_json <> excluded.identity_json
      `)
        sessions.forEach((session) =>
          insert.run(
            props.project.projectId,
            session.id,
            new Date(session.startedAt).toISOString(),
            JSON.stringify(session),
          ),
        )
      }
      const insert = database.prepare(`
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
      events.forEach((event) => {
        const occurredAt = new Date(event.occurredAt).toISOString()
        const id = activityKey({
          parts: [props.project.projectId, event.source, event.sourceId],
        })
        inserted += Number(
          insert.run(
            props.project.projectId,
            id,
            event.sessionId ?? null,
            event.featureId ?? null,
            event.agentId ?? null,
            event.type,
            occurredAt,
            event.source,
            event.sourceId,
            props.origin,
            JSON.stringify(event),
          ).changes,
        )
      })
      if (props.checkpoint) {
        database
          .prepare(`
        INSERT INTO activity_checkpoints (project_id, processor, source_key, cursor) VALUES (?, ?, ?, ?)
        ON CONFLICT(project_id, processor, source_key) DO UPDATE SET cursor = excluded.cursor
      `)
          .run(
            props.project.projectId,
            props.checkpoint.processor,
            props.checkpoint.sourceKey,
            props.checkpoint.cursor,
          )
      }
      return { inserted }
    },
  }).result
}

export function readActivityCheckpoint(props: {
  project: ActivityProject
  processor: string
  sourceKey: string
}): { cursor: string | undefined } {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const row = database
    .prepare(`
    SELECT cursor FROM activity_checkpoints WHERE project_id = ? AND processor = ? AND source_key = ?
  `)
    .get(props.project.projectId, props.processor, props.sourceKey)
  return { cursor: row?.cursor as string | undefined }
}

export function listActivityEvents(props: {
  project: ActivityProject
  featureId?: string
  sessionId?: string
  agentId?: string
  type?: ActivityEventType
  since?: string
  until?: string
  after?: { occurredAt: string; id: string }
  limit?: number
}): { events: ActivityEvent[] } {
  const values: SQLInputValue[] = [props.project.projectId]
  const terms = ['project_id = ?']
  const filters: [string, string | undefined][] = [
    ['feature_id = ?', props.featureId],
    ['session_id = ?', props.sessionId],
    ['agent_id = ?', props.agentId],
    ['event_type = ?', props.type],
    ['occurred_at >= ?', props.since && new Date(props.since).toISOString()],
    ['occurred_at < ?', props.until && new Date(props.until).toISOString()],
  ]
  filters.forEach(([term, value]) => {
    if (value === undefined) return
    terms.push(term)
    values.push(value)
  })
  if (props.after) {
    terms.push('(occurred_at, id) > (?, ?)')
    values.push(new Date(props.after.occurredAt).toISOString(), props.after.id)
  }
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const limit = Number.isFinite(props.limit ?? 100)
    ? Math.max(1, Math.min(500, Math.trunc(props.limit ?? 100)))
    : 100
  const rows = database
    .prepare(`
    SELECT id, event_json, origin FROM activity_events WHERE ${terms.join(' AND ')}
    ORDER BY occurred_at, id LIMIT ?
  `)
    .all(...values, limit)
  return {
    events: rows.map((row) => ({
      ...(JSON.parse(String(row.event_json)) as ActivityEventInput),
      id: String(row.id),
      projectId: props.project.projectId,
      origin: row.origin as ActivityEvent['origin'],
    })),
  }
}

export function readDevelopmentSession(props: {
  project: ActivityProject
  sessionId: string
}): { session: DevelopmentSession | undefined } {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const row = database
    .prepare(`
    SELECT identity_json, started_at FROM activity_sessions WHERE project_id = ? AND id = ?
  `)
    .get(props.project.projectId, props.sessionId)
  return {
    session: row && {
      ...JSON.parse(String(row.identity_json)),
      startedAt: row.started_at,
    },
  }
}

export function pruneRedundantActivity(props: {
  project: ActivityProject
  before: string
  limit?: number
}): { removed: number } {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const result = database
    .prepare(`
    DELETE FROM activity_events WHERE project_id = ? AND id IN (
      SELECT id FROM activity_events WHERE project_id = ? AND source = 'agent-center-runtime'
        AND event_type IN ('tool_activity', 'file_changes') AND occurred_at < ?
        ORDER BY occurred_at, id LIMIT ?
    )
  `)
    .run(
      props.project.projectId,
      props.project.projectId,
      new Date(props.before).toISOString(),
      Math.max(1, Math.min(5000, Math.trunc(props.limit ?? 1000))),
    )
  return { removed: Number(result.changes) }
}
