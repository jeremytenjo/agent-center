import type { DatabaseSync } from 'node:sqlite'

import { DATABASE_ERROR_REASONS, toDatabaseError } from '../databaseError/databaseError'
import { assertDevelopmentMigrationAllowed } from '../databaseIsolation/databaseIsolation'
import type { DatabaseSchema } from '../databaseSchemas/databaseSchemas'
import { migrateDatabase, readMigrationStatus } from '../migrateDatabase/migrateDatabase'
import { openDatabase } from '../openDatabase/openDatabase'
import {
  assertOutsideRepository,
  databaseFileName,
  resolveDatabasePath,
} from '../resolveDatabasePath/resolveDatabasePath'
import { snapshotBeforeMigration } from '../snapshotBeforeMigration/snapshotBeforeMigration'

/** One open connection per database file in this process. */
const connections = new Map<string, DatabaseSync>()
let exitHookInstalled = false

/**
 * The shared entry point for the server, the CLI and scripts. The first call in
 * a process opens the database, applies settings and runs pending migrations;
 * later calls return the same connection. Opening is lazy, so processes that
 * never use the database never create it. The active repository root
 * (`AC_ROOT`) is passed on so the database can never be placed inside it.
 */
export function getDatabase(props: {
  databasePath?: string
  repositoryRoot?: string
  schemas?: DatabaseSchema[]
  busyTimeoutMs?: number
  /** Set only by the explicit `ac database migrate` command. */
  allowDevelopmentMigrations?: boolean
}): { database: DatabaseSync } {
  const databasePath = props.databasePath ?? resolveDatabasePath({}).databasePath
  const existing = connections.get(databasePath)
  if (existing?.isOpen) {
    assertOutsideRepository({
      target: databasePath,
      repositoryRoot: props.repositoryRoot ?? process.env.AC_ROOT,
    })
    return { database: existing }
  }
  const database = openDatabase({
    databasePath,
    busyTimeoutMs: props.busyTimeoutMs,
    repositoryRoot: props.repositoryRoot ?? process.env.AC_ROOT,
  }).database
  try {
    const pending = readMigrationStatus({ database, schemas: props.schemas })
      .migrations.filter((status) => status.state === 'pending')
      .map((status) => ({
        owner: status.owner,
        versions: Array.from(
          { length: status.latestVersion - status.appliedVersion },
          (_, index) => status.appliedVersion + index + 1,
        ),
      }))
    assertDevelopmentMigrationAllowed({
      databasePath,
      fileName: databaseFileName,
      pending,
      allow: props.allowDevelopmentMigrations,
    })
    snapshotBeforeMigration({ database, databasePath, pending })
    migrateDatabase({ database, schemas: props.schemas })
  } catch (error) {
    database.close()
    throw error
  }
  connections.set(databasePath, database)
  if (!exitHookInstalled) {
    exitHookInstalled = true
    // A normal exit closes connections so SQLite checkpoints and removes its WAL
    // file. A crash leaves the WAL in place; SQLite recovers it on next open.
    process.once('exit', () => closeAllDatabases())
  }
  return { database }
}

/** Closes this process's connection to one database. The next `getDatabase` reopens it. */
export function closeDatabase(props: { databasePath?: string }): { closed: boolean } {
  const databasePath = props.databasePath ?? resolveDatabasePath({}).databasePath
  const database = connections.get(databasePath)
  connections.delete(databasePath)
  if (!database?.isOpen) return { closed: false }
  try {
    database.exec('PRAGMA optimize')
  } catch {
    // Optimization is best-effort; closing is what matters.
  }
  try {
    database.close()
  } catch (error) {
    throw toDatabaseError({
      error,
      reason: DATABASE_ERROR_REASONS.closed,
      message: 'Could not close the database cleanly.',
    }).databaseError
  }
  return { closed: true }
}

/** Closes every connection this process opened. Used on shutdown. */
export function closeAllDatabases(): { closed: number } {
  return {
    closed: [...connections.keys()].filter(
      (databasePath) => closeDatabase({ databasePath }).closed,
    ).length,
  }
}
