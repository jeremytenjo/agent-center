import { gitFeatureEvidenceSchema } from '../gitActivity/gitEvidence/gitEvidence'
import { existsSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'

import {
  activityCoverageSchema,
  activityEventSchema,
  developmentSessionSchema,
  preservedActivityMessageSchema,
} from '../../../schemas/activity.schema'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import {
  isDatabaseError,
  isSqliteError,
} from '../../database/databaseError/databaseError'
import type { DatabaseSchema } from '../../database/databaseSchemas/databaseSchemas'
import { assertTestIsolation } from '../../database/databaseIsolation/databaseIsolation'
import { resolveDatabasePath } from '../../database/resolveDatabasePath/resolveDatabasePath'
import { runTransaction } from '../../database/runTransaction/runTransaction'
import { resolveUserDataDirectory } from '../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { ingestActivity } from '../activityStorage/activityStorage'
import {
  activityScopeKey,
  purgeActivityContext,
  type ConversationScope,
} from '../conversationContext/conversationContext'
import {
  registerActivityLocation,
  type ActivityProject,
  type ProjectLocation,
} from '../projectActivity/projectActivity'

const spoolSchema: DatabaseSchema = {
  owner: 'activity-ingestion',
  description: 'Private, bounded staging for uncommitted development activity',
  migrations: [
    {
      version: 1,
      name: 'create activity intake queue',
      sql: `
      CREATE TABLE intake (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        root TEXT NOT NULL,
        checkout_witness TEXT,
        git_witness TEXT,
        payload TEXT NOT NULL,
        is_deletion INTEGER NOT NULL,
        blocked INTEGER NOT NULL DEFAULT 0,
        bytes INTEGER NOT NULL,
        queued_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX intake_by_root ON intake(root, seq);
      CREATE INDEX intake_by_checkout ON intake(checkout_witness, seq);
      CREATE INDEX intake_by_git ON intake(git_witness, seq);
      CREATE TABLE intake_deletions (
        root TEXT NOT NULL,
        checkout_witness TEXT,
        git_witness TEXT,
        feature_scope TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        UNIQUE(root, checkout_witness, feature_scope, conversation_id)
      ) STRICT;
      CREATE INDEX intake_deletions_checkout ON intake_deletions(checkout_witness);
      CREATE INDEX intake_deletions_root ON intake_deletions(root);
      CREATE TABLE intake_totals (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        rows INTEGER NOT NULL,
        bytes INTEGER NOT NULL,
        rejected INTEGER NOT NULL,
        last_reason TEXT
      ) STRICT;
      INSERT INTO intake_totals VALUES (1, 0, 0, 0, NULL);
    `,
    },
  ],
}

const batchSchema = z
  .object({
    events: z.array(activityEventSchema),
    checkpoint: z
      .object({
        processor: z.string().max(128),
        sourceKey: z.string().max(4096),
        cursor: z.string().max(32_768),
        previousCursor: z.string().max(32_768).nullable().optional(),
      })
      .strict()
      .optional(),
    origin: z.enum(['live', 'historical']).optional(),
    sessions: z.array(developmentSessionSchema).optional(),
    messages: z.array(preservedActivityMessageSchema).optional(),
    coverage: z.array(activityCoverageSchema).optional(),
    gitEvidence: z.array(gitFeatureEvidenceSchema).optional(),
  })
  .strict()
export type ActivityBatch = z.input<typeof batchSchema>
const locationSchema = z
  .object({
    root: z.string(),
    checkoutWitness: z.string().optional(),
    gitWitness: z.string().optional(),
    remoteHint: z.string().optional(),
  })
  .strict()
const envelopeSchema = z
  .object({
    location: locationSchema,
    batch: batchSchema.optional(),
    deletion: z
      .object({ conversationId: z.string().min(1), featureId: z.string().optional() })
      .optional(),
    projectId: z.string().optional(),
  })
  .strict()
type Envelope = z.input<typeof envelopeSchema>

const maxBytes = 128 * 1024 * 1024
const maxRows = 8192
const rowLimit = 64

function openSpool(props: { root: string }) {
  const { userDataDirectory } = resolveUserDataDirectory({})
  const spoolPath =
    process.env.AGENT_CENTER_ACTIVITY_SPOOL ??
    join(userDataDirectory, 'activity-ingestion.sqlite')
  let primary: string | undefined
  try {
    primary = resolveDatabasePath({}).databasePath
  } catch {
    /* Intake can stage while the primary path is invalid. */
  }
  if (
    primary &&
    (resolve(spoolPath) === resolve(primary) ||
      (existsSync(spoolPath) &&
        existsSync(primary) &&
        realpathSync(spoolPath) === realpathSync(primary)))
  )
    throw new Error(
      'Activity intake must use a separate SQLite file from the primary database.',
    )
  assertTestIsolation({ target: spoolPath, fileName: 'activity-ingestion.sqlite' })
  const { database } = getDatabase({
    databasePath: spoolPath,
    repositoryRoot: props.root,
    schemas: [spoolSchema],
    busyTimeoutMs: 100,
  })
  database.exec('PRAGMA synchronous = FULL; PRAGMA secure_delete = ON')
  return { database }
}

export function stageActivity(props: {
  location: ProjectLocation
  batch?: ActivityBatch
  deletion?: ConversationScope
  projectId?: string
}): { staged: boolean; ignored?: boolean } {
  const { database } = openSpool({ root: props.location.root })
  // Drop malformed records independently. Only validated, normalized values reach disk.
  const events = props.batch?.events.filter(
    (record) => activityEventSchema.safeParse(record).success,
  )
  const messages = props.batch?.messages?.filter(
    (record) => preservedActivityMessageSchema.safeParse(record).success,
  )
  const sessions = props.batch?.sessions?.filter(
    (record) => developmentSessionSchema.safeParse(record).success,
  )
  const coverage = props.batch?.coverage?.filter(
    (record) => activityCoverageSchema.safeParse(record).success,
  )
  const gitEvidence = props.batch?.gitEvidence?.filter(
    (record) => gitFeatureEvidenceSchema.safeParse(record).success,
  )
  const rejected =
    (props.batch?.gitEvidence?.length ?? 0) -
    (gitEvidence?.length ?? 0) +
    (props.batch?.events.length ?? 0) -
    (events?.length ?? 0) +
    (props.batch?.messages?.length ?? 0) -
    (messages?.length ?? 0) +
    (props.batch?.sessions?.length ?? 0) -
    (sessions?.length ?? 0) +
    (props.batch?.coverage?.length ?? 0) -
    (coverage?.length ?? 0)
  return runTransaction({
    database,
    run: () => {
      const deleted = new Set(
        database
          .prepare(`
        SELECT feature_scope, conversation_id FROM intake_deletions WHERE ${rootFilter}
      `)
          .all(...matchLocation(props))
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
      const preserved = messages?.filter(
        (message) =>
          !deletedExternal.has(message.conversationId) &&
          !deleted.has(activityScopeKey(message)),
      )
      const batch = events && {
        events,
        messages: preserved,
        sessions,
        coverage,
        gitEvidence,
        origin: props.batch?.origin,
        checkpoint: props.batch?.checkpoint,
      }
      const payload = JSON.stringify(
        envelopeSchema.parse({
          location: props.location,
          batch,
          deletion: props.deletion,
          projectId: props.projectId,
        }),
      )
      const size = Buffer.byteLength(payload)
      if (props.deletion) {
        database
          .prepare(`
          INSERT INTO intake_deletions (root, checkout_witness, git_witness, feature_scope, conversation_id)
          SELECT ?, ?, ?, ?, ?
          WHERE NOT EXISTS (SELECT 1 FROM intake_deletions WHERE ${rootFilter}
            AND feature_scope = ? AND conversation_id = ?)
        `)
          .run(
            props.location.root,
            props.location.checkoutWitness ?? null,
            props.location.gitWitness ?? null,
            props.deletion.featureId ?? '',
            props.deletion.conversationId,
            ...matchLocation(props),
            props.deletion.featureId ?? '',
            props.deletion.conversationId,
          )
        const pending = database
          .prepare(`
          SELECT seq, payload, bytes FROM intake WHERE ${rootFilter}
            AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(payload) THEN payload ELSE '{}' END, '$.batch.messages') AS message
              WHERE json_extract(message.value, '$.conversationId') = ?
              AND (? LIKE 'external:%' OR COALESCE(json_extract(message.value, '$.featureId'), '') = ?))
        `)
          .all(
            ...matchLocation(props),
            props.deletion.conversationId,
            props.deletion.conversationId,
            props.deletion.featureId ?? '',
          )
        pending.forEach((row) => {
          const envelope = envelopeSchema.parse(JSON.parse(String(row.payload)))
          if (!envelope.batch || !props.deletion) return
          const messages = envelope.batch.messages?.filter(
            (message) =>
              message.conversationId !== props.deletion?.conversationId ||
              (!message.conversationId.startsWith('external:') &&
                (message.featureId ?? '') !== (props.deletion?.featureId ?? '')),
          )
          const payload = JSON.stringify({
            ...envelope,
            batch: { ...envelope.batch, messages },
          })
          const bytes = Buffer.byteLength(payload)
          database
            .prepare('UPDATE intake SET payload = ?, bytes = ? WHERE seq = ?')
            .run(payload, bytes, row.seq!)
          database
            .prepare('UPDATE intake_totals SET bytes = bytes + ? WHERE id = 1')
            .run(bytes - Number(row.bytes))
        })
      }
      if (
        !props.deletion &&
        !props.batch?.checkpoint &&
        !events?.length &&
        !preserved?.length &&
        !sessions?.length &&
        !coverage?.length &&
        !gitEvidence?.length &&
        rejected === 0
      )
        return { staged: false, ignored: true }
      const totals = database
        .prepare('SELECT rows, bytes FROM intake_totals WHERE id = 1')
        .get()
      // Reserve capacity for deletion markers.
      const rowCap = props.deletion ? maxRows + 128 : maxRows
      const byteCap = props.deletion ? maxBytes + 128 * 4096 : maxBytes
      const full =
        Number(totals?.rows) >= rowCap || Number(totals?.bytes) + size > byteCap
      if (full || rejected)
        database
          .prepare(`
        UPDATE intake_totals SET rejected = rejected + ?, last_reason = ? WHERE id = 1
      `)
          .run(rejected + Number(full), full ? 'spool-full' : 'invalid-record')
      if (
        full ||
        (!props.deletion &&
          !props.batch?.checkpoint &&
          !events?.length &&
          !preserved?.length &&
          !sessions?.length &&
          !coverage?.length &&
          !gitEvidence?.length)
      )
        return { staged: false }
      database
        .prepare(`
        INSERT INTO intake (root, checkout_witness, git_witness, payload, is_deletion, bytes, queued_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
        .run(
          props.location.root,
          props.location.checkoutWitness ?? null,
          props.location.gitWitness ?? null,
          payload,
          props.deletion ? 1 : 0,
          size,
          Date.now(),
        )
      database
        .prepare(
          'UPDATE intake_totals SET rows = rows + 1, bytes = bytes + ? WHERE id = 1',
        )
        .run(size)
      return { staged: true }
    },
  }).result
}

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

const rootFilter = `
  ((root = ? AND (checkout_witness = ? OR checkout_witness IS NULL))
    OR checkout_witness = ?)
`

function matchLocation(props: {
  location: ProjectLocation
}): [string, string | null, string | null] {
  const witness = props.location.checkoutWitness ?? null
  return [props.location.root, witness, witness]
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

export function readActivityIntakeDiagnostics(props: { root: string }) {
  const { database } = openSpool(props)
  const summary = database
    .prepare('SELECT rows, bytes, rejected, last_reason FROM intake_totals WHERE id = 1')
    .get()
  const oldest = database
    .prepare('SELECT queued_at FROM intake ORDER BY seq LIMIT 1')
    .get()
  return {
    pendingBatches: Number(summary?.rows ?? 0),
    blockedBatches: Number(
      database.prepare('SELECT COUNT(*) AS count FROM intake WHERE blocked = 1').get()
        ?.count ?? 0,
    ),
    pendingBytes: Number(summary?.bytes ?? 0),
    rejectedRecords: Number(summary?.rejected ?? 0),
    lastRejection: summary?.last_reason ?? null,
    oldestPendingAt: oldest ? new Date(Number(oldest.queued_at)).toISOString() : null,
  }
}

export function checkpointActivitySpool(props: { root: string }): void {
  const { database } = openSpool(props)
  // An active reader can keep WAL frames until its transaction ends.
  database.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()
}

export function readPendingActivityContext(
  props: { project: ActivityProject } & ConversationScope,
): { pending: boolean } {
  try {
    const { database: primary } = getDatabase({
      repositoryRoot: props.project.repositoryRoot,
    })
    const row = primary
      .prepare(
        'SELECT checkout_witness, git_witness FROM activity_locations WHERE root = ? AND project_id = ?',
      )
      .get(props.project.repositoryRoot, props.project.projectId)
    const { database } = openSpool({ root: props.project.repositoryRoot })
    const location: ProjectLocation = {
      root: props.project.repositoryRoot,
      checkoutWitness:
        typeof row?.checkout_witness === 'string' ? row.checkout_witness : undefined,
      gitWitness: typeof row?.git_witness === 'string' ? row.git_witness : undefined,
    }
    const pending = database
      .prepare(`
      SELECT 1 FROM intake WHERE ${rootFilter} AND EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(payload) THEN payload ELSE '{}' END, '$.batch.coverage') AS coverage
        WHERE json_extract(coverage.value, '$.conversationId') = ? AND COALESCE(json_extract(coverage.value, '$.featureId'), '') = ?
      ) LIMIT 1
    `)
      .get(...matchLocation({ location }), props.conversationId, props.featureId ?? '')
    return { pending: Boolean(pending) }
  } catch {
    return { pending: true }
  }
}
