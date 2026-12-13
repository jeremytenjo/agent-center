import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import {
  DATABASE_ERROR_REASONS,
  DatabaseError,
  isDatabaseError,
  toDatabaseError,
} from '../databaseError/databaseError'
import {
  type DatabaseMigration,
  type DatabaseSchema,
  databaseSchemas,
  validateDatabaseSchemas,
} from '../databaseSchemas/databaseSchemas'
import { runTransaction } from '../runTransaction/runTransaction'

/** The ledger of applied migrations. It belongs to the infrastructure, not to a feature. */
export const migrationLedgerTable = 'agent_center_migrations'

export type AppliedMigration = {
  owner: string
  version: number
  name: string
  checksum: string
  appliedAt: string
}

export type MigrationStatus = {
  owner: string
  appliedVersion: number
  latestVersion: number
  pending: number
  /** `unregistered`: the database has migrations for an owner this code does not know. */
  state: 'current' | 'pending' | 'newer_than_code' | 'checksum_mismatch' | 'unregistered'
  /** Applied versions whose recorded checksum no longer matches the code. */
  mismatchedVersions?: number[]
}

type LedgerRow = {
  owner: string
  version: number
  name: string
  checksum: string
  applied_at: string
}

function checksumOf(props: { migration: DatabaseMigration }): string {
  const hash = createHash('sha256').update(props.migration.sql)
  const legacy = props.migration.legacyPrerequisite
  if (legacy) hash.update(JSON.stringify([legacy.version, legacy.checksum, legacy.sql]))
  return hash.digest('hex')
}

function matchesAppliedMigration(props: {
  schema: DatabaseSchema
  version: number
  checksum: string
}): boolean {
  const migration = props.schema.migrations[props.version - 1]
  if (!migration || checksumOf({ migration }) === props.checksum) return true
  return props.schema.migrations.some(
    (candidate) =>
      candidate.legacyPrerequisite?.version === props.version &&
      candidate.legacyPrerequisite.checksum === props.checksum,
  )
}

function ensureLedger(props: { database: DatabaseSync }): void {
  runTransaction({
    database: props.database,
    run: () =>
      props.database.exec(`CREATE TABLE IF NOT EXISTS ${migrationLedgerTable} (
        owner TEXT NOT NULL,
        version INTEGER NOT NULL,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TEXT NOT NULL,
        PRIMARY KEY (owner, version)
      ) STRICT`),
  })
}

function readLedger(props: { database: DatabaseSync }): LedgerRow[] {
  const exists = props.database
    .prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?")
    .get(migrationLedgerTable)
  if (!exists) return []
  return props.database
    .prepare(
      `SELECT owner, version, name, checksum, applied_at FROM ${migrationLedgerTable} ORDER BY owner, version`,
    )
    .all() as LedgerRow[]
}

/** Compares the registered schemas with the ledger without changing anything. */
export function readMigrationStatus(props: {
  database: DatabaseSync
  schemas?: DatabaseSchema[]
}): { migrations: MigrationStatus[] } {
  const schemas = validateDatabaseSchemas({
    schemas: props.schemas ?? databaseSchemas,
  }).schemas
  const ledger = readLedger({ database: props.database })
  const registered = schemas.map((schema): MigrationStatus => {
    const applied = ledger.filter((row) => row.owner === schema.owner)
    const appliedVersion = applied.reduce(
      (highest, row) => Math.max(highest, row.version),
      0,
    )
    const latestVersion = schema.migrations.length
    const mismatchedVersions = applied
      .filter(
        (row) =>
          !matchesAppliedMigration({
            schema,
            version: row.version,
            checksum: row.checksum,
          }),
      )
      .map((row) => row.version)
    const mismatch = mismatchedVersions.length > 0
    const state: MigrationStatus['state'] = mismatch
      ? 'checksum_mismatch'
      : appliedVersion > latestVersion
        ? 'newer_than_code'
        : appliedVersion < latestVersion
          ? 'pending'
          : 'current'
    return {
      owner: schema.owner,
      appliedVersion,
      latestVersion,
      pending: Math.max(latestVersion - applied.length, 0),
      state,
      ...(mismatch ? { mismatchedVersions } : {}),
    }
  })
  const unregistered = [...new Set(ledger.map((row) => row.owner))]
    .filter((owner) => !schemas.some((schema) => schema.owner === owner))
    .map((owner): MigrationStatus => ({
      owner,
      appliedVersion: ledger
        .filter((row) => row.owner === owner)
        .reduce((highest, row) => Math.max(highest, row.version), 0),
      latestVersion: 0,
      pending: 0,
      state: 'unregistered',
    }))
  return { migrations: [...registered, ...unregistered] }
}

function assertCompatible(props: { migrations: MigrationStatus[] }): void {
  props.migrations.forEach((status) => {
    if (status.state === 'checksum_mismatch')
      throw new DatabaseError({
        reason: DATABASE_ERROR_REASONS.migrationChecksumMismatch,
        message: `Applied migration ${(status.mismatchedVersions ?? []).map((version) => `v${version}`).join(', ')} for "${status.owner}" no longer matches the code. Applied migrations must not be edited; restore the original migration and add a new version instead. The database was not changed.`,
        details: { owner: status.owner, versions: status.mismatchedVersions ?? [] },
      })
    if (status.state === 'newer_than_code')
      throw new DatabaseError({
        reason: DATABASE_ERROR_REASONS.newerThanCode,
        message: `The database has "${status.owner}" at version ${status.appliedVersion}, but this Agent Center only knows version ${status.latestVersion}. Update Agent Center; the database was not changed.`,
        details: {
          owner: status.owner,
          appliedVersion: status.appliedVersion,
          latestVersion: status.latestVersion,
        },
      })
  })
}

/**
 * Brings the database up to the registered schemas. Each pending migration runs
 * in its own immediate transaction that first rechecks the ledger, so processes
 * starting at the same time apply every migration exactly once: the second one
 * waits on the write lock and then finds it applied. A failing migration is
 * rolled back, later ones are not attempted, and the database is never deleted
 * or recreated. Safe to call repeatedly.
 */
export function migrateDatabase(props: {
  database: DatabaseSync
  schemas?: DatabaseSchema[]
}): {
  migration: { applied: AppliedMigration[]; status: MigrationStatus[] }
} {
  const schemas = validateDatabaseSchemas({
    schemas: props.schemas ?? databaseSchemas,
  }).schemas
  try {
    ensureLedger({ database: props.database })
  } catch (error) {
    throw toDatabaseError({
      error,
      reason: DATABASE_ERROR_REASONS.migrationFailed,
      message: 'Could not prepare the migration ledger.',
    }).databaseError
  }
  assertCompatible({
    migrations: readMigrationStatus({ database: props.database, schemas }).migrations,
  })
  const ordered = [...schemas].sort((a, b) => a.owner.localeCompare(b.owner))
  const applied = ordered.flatMap((schema) =>
    schema.migrations.flatMap((migration): AppliedMigration[] => {
      const checksum = checksumOf({ migration })
      try {
        return runTransaction({
          database: props.database,
          run: (): AppliedMigration[] => {
            const existing = props.database
              .prepare(
                `SELECT checksum FROM ${migrationLedgerTable} WHERE owner = ? AND version = ?`,
              )
              .get(schema.owner, migration.version) as { checksum: string } | undefined
            if (existing) {
              if (
                !matchesAppliedMigration({
                  schema,
                  version: migration.version,
                  checksum: existing.checksum,
                })
              )
                assertCompatible({
                  migrations: readMigrationStatus({ database: props.database, schemas })
                    .migrations,
                })
              return []
            }
            const legacy = migration.legacyPrerequisite
            if (
              legacy &&
              props.database
                .prepare(
                  `SELECT 1 FROM ${migrationLedgerTable} WHERE owner = ? AND version = ? AND checksum = ?`,
                )
                .get(schema.owner, legacy.version, legacy.checksum)
            )
              props.database.exec(legacy.sql)
            props.database.exec(migration.sql)
            const appliedAt = new Date().toISOString()
            props.database
              .prepare(
                `INSERT INTO ${migrationLedgerTable} (owner, version, name, checksum, applied_at) VALUES (?, ?, ?, ?, ?)`,
              )
              .run(schema.owner, migration.version, migration.name, checksum, appliedAt)
            return [
              {
                owner: schema.owner,
                version: migration.version,
                name: migration.name,
                checksum,
                appliedAt,
              },
            ]
          },
        }).result
      } catch (error) {
        if (
          isDatabaseError(error) &&
          error.reason !== DATABASE_ERROR_REASONS.transactionFailed
        )
          throw error
        throw new DatabaseError({
          reason: DATABASE_ERROR_REASONS.migrationFailed,
          message: `Migration ${schema.owner} v${migration.version} (${migration.name}) failed and was rolled back; later migrations were not attempted and existing data is unchanged. Fix the migration and start Agent Center again.`,
          details: {
            owner: schema.owner,
            version: migration.version,
            name: migration.name,
            ...(isDatabaseError(error) ? error.details : {}),
          },
          cause: error,
        })
      }
    }),
  )
  return {
    migration: {
      applied,
      status: readMigrationStatus({ database: props.database, schemas }).migrations,
    },
  }
}
