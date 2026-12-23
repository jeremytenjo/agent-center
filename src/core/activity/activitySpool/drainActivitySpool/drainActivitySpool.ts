import {
  type Envelope,
  type ActivityBatch,
  openSpool,
  rowLimit,
  envelopeSchema,
} from '../spoolStore/spoolStore'
import {
  type ProjectLocation,
  type ActivityProject,
  registerActivityLocation,
} from '../../projectActivity/projectActivity'
import { getDatabase } from '../../../database/databaseConnection/databaseConnection'
import { runTransaction } from '../../../database/runTransaction/runTransaction'
import { purgeActivityContext } from '../../conversationContext/conversationContext'
import { ingestActivity } from '../../activityStorage/activityStorage'
import {
  isDatabaseError,
  isSqliteError,
} from '../../../database/databaseError/databaseError'
import { rootFilter, matchLocation } from '../spoolStore/spoolStore'

function applyEnvelope(props: {
  envelope: Envelope
  location: ProjectLocation
  destination?: ActivityProject
}): {
  rejected: number
} {
  const { database } = getDatabase({
    repositoryRoot: props.destination?.repositoryRoot ?? props.location.root,
    busyTimeoutMs: 50,
  })
  const timeout = Number(database.prepare('PRAGMA busy_timeout').get()?.timeout ?? 5000)
  database.exec(
    'PRAGMA busy_timeout = 50; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON',
  )
  try {
    const project =
      props.destination ?? registerActivityLocation({ location: props.location }).project
    if (props.envelope.projectId && props.envelope.projectId !== project.projectId)
      throw new Error('Activity intake belongs to a different project association.')
    if (props.envelope.deletion) {
      const deletion = props.envelope.deletion
      runTransaction({
        database,
        run: () =>
          purgeActivityContext({ database, projectId: project.projectId, ...deletion }),
      })
      return { rejected: 0 }
    }
    const batch = props.envelope.batch
    if (!batch) return { rejected: 1 }
    const knownSessions = new Set(batch.sessions?.map((session) => session.id))
    const lookup = database.prepare(
      'SELECT 1 FROM activity_sessions WHERE project_id = ? AND id = ?',
    )
    const hasSession = (record: { sessionId?: string }) =>
      !record.sessionId ||
      knownSessions.has(record.sessionId) ||
      Boolean(lookup.get(project.projectId, record.sessionId))
    const events = batch.events.filter(hasSession)
    const messages = batch.messages?.filter(hasSession)
    ingestActivity({
      project,
      origin: batch.origin ?? 'live',
      events,
      messages,
      coverage: batch.coverage,
      sessions: batch.sessions,
      checkpoint: batch.checkpoint,
      gitEvidence: batch.gitEvidence,
    })
    return {
      rejected:
        batch.events.length -
        events.length +
        (batch.messages?.length ?? 0) -
        (messages?.length ?? 0),
    }
  } finally {
    database.exec(`PRAGMA busy_timeout = ${timeout}; PRAGMA synchronous = NORMAL`)
  }
}

export function commitActivityCapture(props: {
  location: ProjectLocation
  batch: ActivityBatch
}): { captured: boolean } {
  const { rejected } = applyEnvelope({
    location: props.location,
    envelope: { location: props.location, batch: props.batch },
  })
  return { captured: rejected === 0 }
}

function drainLocation(props: {
  location: ProjectLocation
  destination?: ActivityProject
  limit?: number
}): {
  pending: boolean
  reason?: string
} {
  const { database } = openSpool({ root: props.location.root })
  const query = database.prepare(
    `SELECT seq FROM intake WHERE ${rootFilter} ${props.destination ? '' : 'AND blocked = 0'} ORDER BY is_deletion DESC, seq LIMIT ?`,
  )
  const candidates = query.all(
    ...matchLocation(props),
    Math.min(props.limit ?? rowLimit, rowLimit),
  )
  let reason: string | undefined
  candidates.some((candidate) => {
    try {
      runTransaction({
        database,
        run: () => {
          // Serialize processing and deletion across processes. A failed primary
          // transaction leaves the staging row available for the next attempt.
          const row = database
            .prepare('SELECT payload, bytes FROM intake WHERE seq = ?')
            .get(candidate.seq)
          if (!row) return
          let envelope: Envelope | undefined
          try {
            const parsed = envelopeSchema.safeParse(JSON.parse(String(row.payload)))
            if (parsed.success) envelope = parsed.data
          } catch {
            /* The record is malformed. Do not retain its payload. */
          }
          const rejected = envelope
            ? applyEnvelope({
                envelope,
                location: props.location,
                destination: props.destination,
              }).rejected
            : 1
          if (rejected)
            database
              .prepare(
                'UPDATE intake_totals SET rejected = rejected + ?, last_reason = ? WHERE id = 1',
              )
              .run(rejected, envelope ? 'missing-session' : 'malformed-intake')
          database.prepare('DELETE FROM intake WHERE seq = ?').run(candidate.seq)
          database
            .prepare(
              'UPDATE intake_totals SET rows = rows - 1, bytes = bytes - ? WHERE id = 1',
            )
            .run(row.bytes!)
        },
      })
      return false
    } catch (error) {
      reason = isDatabaseError(error)
        ? error.reason
        : isSqliteError(error)
          ? 'sqlite-error'
          : 'association-conflict'
      // A conflicting explicit reassociation requires operator action. Preserve
      // the record, but allow the other work on this checkout to proceed.
      if (reason === 'association-conflict') {
        database
          .prepare('UPDATE intake SET blocked = 1 WHERE seq = ?')
          .run(candidate.seq!)
        return false
      }
      // SQL constraints are permanent for this entry. Keep only the redacted
      // rejection reason so the queue can continue without retaining bad data.
      const cause = isDatabaseError(error) ? error.cause : error
      if (!isSqliteError(cause) || (cause.errcode & 0xff) !== 19) return true
      runTransaction({
        database,
        run: () => {
          const item = database
            .prepare('DELETE FROM intake WHERE seq = ? RETURNING bytes')
            .get(candidate.seq!)
          if (item)
            database
              .prepare(`
          UPDATE intake_totals SET rows = rows - 1, bytes = bytes - ?, rejected = rejected + 1, last_reason = 'sqlite-constraint' WHERE id = 1
        `)
              .run(item.bytes!)
        },
      })
      return false
    }
  })
  return { pending: Boolean(query.get(...matchLocation(props), 1)), reason }
}

export function drainActivitySpool(props: {
  location: ProjectLocation
  limit?: number
}): {
  pending: boolean
  reason?: string
} {
  return drainLocation({ location: props.location, limit: props.limit })
}

// An explicit reassociation can recover intake from a disappeared checkout
// even when a cross-filesystem move replaced its filesystem witness.
export function replayAssociatedActivitySpool(props: { project: ActivityProject }): {
  pending: boolean
} {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const rows = database
    .prepare(`
    SELECT root, checkout_witness FROM activity_locations WHERE project_id = ? AND root <> ?
    UNION SELECT root, checkout_witness FROM activity_location_history WHERE project_id = ? AND root <> ?
  `)
    .all(
      props.project.projectId,
      props.project.repositoryRoot,
      props.project.projectId,
      props.project.repositoryRoot,
    )
  const results = rows.map((row) =>
    drainLocation({
      location: {
        root: String(row.root),
        checkoutWitness:
          typeof row.checkout_witness === 'string' ? row.checkout_witness : undefined,
      },
      destination: props.project,
    }),
  )
  return { pending: results.some((result) => result.pending) }
}
