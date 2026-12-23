import type { DatabaseSchema } from '../../../database/databaseSchemas/databaseSchemas'
import { z } from 'zod'
import {
  activityEventSchema,
  developmentSessionSchema,
  preservedActivityMessageSchema,
  activityCoverageSchema,
} from '../../../../schemas/activity.schema'
import { gitFeatureEvidenceSchema } from '../../gitActivity/gitEvidence/gitEvidence'
import { resolveUserDataDirectory } from '../../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { join, resolve } from 'node:path'
import { resolveDatabasePath } from '../../../database/resolveDatabasePath/resolveDatabasePath'
import { existsSync, realpathSync } from 'node:fs'
import { assertTestIsolation } from '../../../database/databaseIsolation/databaseIsolation'
import { getDatabase } from '../../../database/databaseConnection/databaseConnection'
import type { ProjectLocation } from '../../projectActivity/projectActivity'

export const rootFilter = `
  ((root = ? AND (checkout_witness = ? OR checkout_witness IS NULL))
    OR checkout_witness = ?)
`

export function matchLocation(props: {
  location: ProjectLocation
}): [string, string | null, string | null] {
  const witness = props.location.checkoutWitness ?? null
  return [props.location.root, witness, witness]
}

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

export const envelopeSchema = z
  .object({
    location: locationSchema,
    batch: batchSchema.optional(),
    deletion: z
      .object({ conversationId: z.string().min(1), featureId: z.string().optional() })
      .optional(),
    projectId: z.string().optional(),
  })
  .strict()

export type Envelope = z.input<typeof envelopeSchema>

export const maxBytes = 128 * 1024 * 1024

export const maxRows = 8192

export const rowLimit = 64

export function openSpool(props: { root: string }) {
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
