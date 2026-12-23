import { gitFeatureEvidenceSchema } from '../gitActivity/gitEvidence/gitEvidence'

import {
  activityCoverageSchema,
  activityEventSchema,
  developmentSessionSchema,
  preservedActivityMessageSchema,
} from '../../../schemas/activity.schema'

import { runTransaction } from '../../database/runTransaction/runTransaction'

import {
  activityScopeKey,
  type ConversationScope,
} from '../conversationContext/conversationContext'
import type { ProjectLocation } from '../projectActivity/projectActivity'
import {
  type ActivityBatch,
  openSpool,
  envelopeSchema,
  maxRows,
  maxBytes,
} from './spoolStore/spoolStore'
import { rootFilter, matchLocation } from './spoolStore/spoolStore'
import type { DatabaseSync } from 'node:sqlite'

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
      updatePendingActivity({ props, database })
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

function updatePendingActivity({
  props,
  database,
}: {
  props: {
    location: ProjectLocation
    batch?: ActivityBatch
    deletion?: ConversationScope
    projectId?: string
  }
  database: DatabaseSync
}) {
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
}
export function checkpointActivitySpool(props: { root: string }): void {
  const { database } = openSpool(props)
  // An active reader can keep WAL frames until its transaction ends.
  database.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()
}
