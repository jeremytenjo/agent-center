import { chmodSync, closeSync, existsSync, mkdirSync, openSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import {
  DATABASE_ERROR_REASONS,
  DatabaseError,
  toDatabaseError,
} from '../databaseError/databaseError'
import { assertTestIsolation } from '../databaseIsolation/databaseIsolation'
import {
  assertOutsideRepository,
  databaseFileName,
} from '../resolveDatabasePath/resolveDatabasePath'

const SQLITE_BUSY = 5
const WAL_RETRY_MS = 25

/**
 * Switches the connection to WAL. The switch needs an exclusive lock, and
 * SQLite answers busy at once instead of using the busy timeout when other
 * processes open a new database at the same moment, so it is retried here
 * until the busy timeout runs out.
 */
function enableWal(props: { database: DatabaseSync; timeoutMs: number }): {
  journal: { journal_mode?: string } | undefined
} {
  const deadline = Date.now() + props.timeoutMs
  const pause = new Int32Array(new SharedArrayBuffer(4))
  for (;;) {
    try {
      return {
        journal: props.database.prepare('PRAGMA journal_mode = WAL').get() as
          | { journal_mode?: string }
          | undefined,
      }
    } catch (error) {
      const code = (error as { errcode?: unknown }).errcode
      const busy = typeof code === 'number' && (code & 0xff) === SQLITE_BUSY
      if (!busy || Date.now() >= deadline) throw error
      Atomics.wait(pause, 0, 0, WAL_RETRY_MS)
    }
  }
}

/**
 * Connection settings, applied to every connection (see docs/local-database.md):
 * - WAL lets readers in other processes continue while one process writes.
 * - `synchronous = NORMAL` is corruption-safe in WAL mode; a power loss can drop
 *   only the most recent commits, which avoids an fsync per transaction.
 * - The busy timeout absorbs short write contention between local processes.
 * - Foreign keys are off by default in SQLite and must be enabled per connection.
 */
export const databaseSettings = {
  journalMode: 'wal',
  synchronous: 'NORMAL',
  busyTimeoutMs: 5000,
  foreignKeys: true,
} as const

const ownerOnlyFile = 0o600
const ownerOnlyDirectory = 0o700

/**
 * The one routine that opens an Agent Center database file. It creates the file
 * owner-only, applies the connection settings and proves the file is a readable
 * SQLite database. It never deletes, truncates or recreates an existing file: a
 * damaged one is reported with reason `corrupt` and left as it is.
 */
export function openDatabase(props: {
  databasePath: string
  repositoryRoot?: string
  busyTimeoutMs?: number
}): { database: DatabaseSync } {
  if (!path.isAbsolute(props.databasePath))
    throw new DatabaseError({
      reason: DATABASE_ERROR_REASONS.invalidPath,
      message: 'The database path must be absolute.',
    })
  assertOutsideRepository({
    target: props.databasePath,
    repositoryRoot: props.repositoryRoot,
  })
  // Before anything touches the disk: a test never opens the user's database.
  assertTestIsolation({ target: props.databasePath, fileName: databaseFileName })
  const posix = process.platform !== 'win32'
  try {
    mkdirSync(path.dirname(props.databasePath), {
      recursive: true,
      mode: ownerOnlyDirectory,
    })
    // Create the file before SQLite does so it never exists with wider permissions.
    // SQLite gives its -wal and -shm sidecars the main file's permissions.
    if (!existsSync(props.databasePath))
      closeSync(openSync(props.databasePath, 'a', ownerOnlyFile))
    if (posix) chmodSync(props.databasePath, ownerOnlyFile)
  } catch (error) {
    throw toDatabaseError({
      error,
      reason: DATABASE_ERROR_REASONS.openFailed,
      message: 'Could not prepare the database file.',
    }).databaseError
  }
  let database: DatabaseSync
  try {
    database = new DatabaseSync(props.databasePath)
  } catch (error) {
    throw toDatabaseError({
      error,
      reason: DATABASE_ERROR_REASONS.openFailed,
      message: 'Could not open the database.',
    }).databaseError
  }
  try {
    database.exec(
      `PRAGMA busy_timeout = ${props.busyTimeoutMs ?? databaseSettings.busyTimeoutMs}`,
    )
    const { journal } = enableWal({
      database,
      timeoutMs: props.busyTimeoutMs ?? databaseSettings.busyTimeoutMs,
    })
    if (journal?.journal_mode !== databaseSettings.journalMode)
      throw new DatabaseError({
        reason: DATABASE_ERROR_REASONS.unsupportedFilesystem,
        message:
          'The database could not use write-ahead logging. Keep the database on a local filesystem; network filesystems are not supported.',
        details: { journalMode: journal?.journal_mode ?? null },
      })
    database.exec(`PRAGMA synchronous = ${databaseSettings.synchronous}`)
    database.exec('PRAGMA foreign_keys = ON')
    // Reading the schema proves the file is a database before anyone uses it.
    database.prepare('SELECT count(*) AS tables FROM sqlite_schema').get()
  } catch (error) {
    database.close()
    throw toDatabaseError({
      error,
      reason: DATABASE_ERROR_REASONS.openFailed,
      message: 'Could not initialize the database.',
    }).databaseError
  }
  return { database }
}
