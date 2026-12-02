import { existsSync, statSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'

import {
  checkDatabaseIntegrity,
  type DatabaseIntegrity,
} from '../checkDatabaseIntegrity/checkDatabaseIntegrity'
import { isDatabaseError } from '../databaseError/databaseError'
import type { DatabaseSchema } from '../databaseSchemas/databaseSchemas'
import {
  type MigrationStatus,
  readMigrationStatus,
} from '../migrateDatabase/migrateDatabase'
import { openDatabase } from '../openDatabase/openDatabase'

export type DatabaseHealth = {
  status: 'healthy' | 'needs_migration' | 'unhealthy' | 'missing' | 'unavailable'
  path: string
  sizeBytes: number
  runtime: { node: string; electron: string | null; sqlite: string | null }
  settings: {
    journalMode: string
    foreignKeys: boolean
    busyTimeoutMs: number
    synchronous: number
  } | null
  fts5: boolean | null
  integrity: DatabaseIntegrity | null
  migrations: MigrationStatus[]
  /** Set when the database could not be opened; describes the failure, not stored data. */
  error: { reason: string; message: string } | null
}

const pragma = (props: { database: DatabaseSync; name: string }): unknown =>
  Object.values(
    props.database.prepare(`PRAGMA ${props.name}`).get() as Record<string, unknown>,
  )[0]

/**
 * Reports the database's health for internal tools: location, runtime and
 * SQLite versions, connection settings, FTS5 support, integrity and migration
 * state. It opens its own short-lived connection, never creates a missing
 * database, never migrates and never repairs.
 */
export function inspectDatabase(props: {
  databasePath: string
  repositoryRoot?: string
  schemas?: DatabaseSchema[]
  check?: 'quick' | 'full'
}): { health: DatabaseHealth } {
  const base: DatabaseHealth = {
    status: 'missing',
    path: props.databasePath,
    sizeBytes: 0,
    runtime: {
      node: process.versions.node,
      electron: process.versions.electron ?? null,
      sqlite: null,
    },
    settings: null,
    fts5: null,
    integrity: null,
    migrations: [],
    error: null,
  }
  if (!existsSync(props.databasePath)) return { health: base }
  const sizeBytes = statSync(props.databasePath).size
  let database: DatabaseSync
  try {
    database = openDatabase({
      databasePath: props.databasePath,
      repositoryRoot: props.repositoryRoot,
    }).database
  } catch (error) {
    if (!isDatabaseError(error)) throw error
    return {
      health: {
        ...base,
        status: 'unavailable',
        sizeBytes,
        error: { reason: error.reason, message: error.message },
      },
    }
  }
  try {
    const integrity = checkDatabaseIntegrity({ database, check: props.check }).integrity
    const migrations = readMigrationStatus({
      database,
      schemas: props.schemas,
    }).migrations
    const blocked = migrations.some(
      (migration) =>
        migration.state === 'checksum_mismatch' || migration.state === 'newer_than_code',
    )
    return {
      health: {
        ...base,
        status:
          !integrity.ok || blocked
            ? 'unhealthy'
            : migrations.some((migration) => migration.state === 'pending')
              ? 'needs_migration'
              : 'healthy',
        sizeBytes,
        runtime: {
          ...base.runtime,
          sqlite: String(
            (
              database.prepare('SELECT sqlite_version() AS version').get() as {
                version: string
              }
            ).version,
          ),
        },
        settings: {
          journalMode: String(pragma({ database, name: 'journal_mode' })),
          foreignKeys: pragma({ database, name: 'foreign_keys' }) === 1,
          busyTimeoutMs: Number(pragma({ database, name: 'busy_timeout' })),
          synchronous: Number(pragma({ database, name: 'synchronous' })),
        },
        fts5:
          (
            database
              .prepare("SELECT sqlite_compileoption_used('ENABLE_FTS5') AS fts5")
              .get() as { fts5: number }
          ).fts5 === 1,
        integrity,
        migrations,
      },
    }
  } finally {
    database.close()
  }
}
