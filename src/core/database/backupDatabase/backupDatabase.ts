import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'

import {
  checkDatabaseIntegrity,
  type DatabaseIntegrity,
} from '../checkDatabaseIntegrity/checkDatabaseIntegrity'
import {
  DATABASE_ERROR_REASONS,
  DatabaseError,
  toDatabaseError,
} from '../databaseError/databaseError'
import { assertOutsideRepository } from '../resolveDatabasePath/resolveDatabasePath'

export type DatabaseBackup = {
  path: string
  sizeBytes: number
  integrity: DatabaseIntegrity
}

const removeTemporary = (props: { file: string }): void =>
  ['', '-wal', '-shm', '-journal'].forEach((suffix) =>
    rmSync(`${props.file}${suffix}`, { force: true }),
  )

/** `<database folder>/backups/agent-center-<time>.sqlite` */
export function defaultBackupPath(props: { databasePath: string; now?: Date }): {
  backupPath: string
} {
  const stamp = (props.now ?? new Date()).toISOString().replace(/[:.]/g, '-')
  return {
    backupPath: path.join(
      path.dirname(props.databasePath),
      'backups',
      `agent-center-${stamp}.sqlite`,
    ),
  }
}

/**
 * Writes a consistent copy of a live database with SQLite's online backup API,
 * which reads committed pages from the WAL as well as the main file; copying
 * the main file alone would miss them. The copy is written to a temporary file,
 * checked for integrity, made owner-only and only then moved into place, so a
 * backup that exists is a valid one. It never overwrites an existing file.
 */
export async function backupDatabase(props: {
  database: DatabaseSync
  destination?: string
  repositoryRoot?: string
}): Promise<{ backup: DatabaseBackup }> {
  const source = props.database.location()
  if (!source)
    throw new DatabaseError({
      reason: DATABASE_ERROR_REASONS.backupFailed,
      message: 'Only a file database can be backed up.',
    })
  const destination = path.resolve(
    props.destination ?? defaultBackupPath({ databasePath: source }).backupPath,
  )
  assertOutsideRepository({ target: destination, repositoryRoot: props.repositoryRoot })
  if (existsSync(destination))
    throw new DatabaseError({
      reason: DATABASE_ERROR_REASONS.backupFailed,
      message: 'The backup destination already exists; choose a new file.',
    })
  const temporary = `${destination}.partial`
  try {
    mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 })
    removeTemporary({ file: temporary })
    await backup(props.database, temporary)
    if (process.platform !== 'win32') chmodSync(temporary, 0o600)
    const copy = new DatabaseSync(temporary)
    const integrity = (() => {
      try {
        // Keep the copy a single self-contained file.
        copy.exec('PRAGMA journal_mode = DELETE')
        return checkDatabaseIntegrity({ database: copy, check: 'full' }).integrity
      } finally {
        copy.close()
      }
    })()
    if (!integrity.ok)
      throw new DatabaseError({
        reason: DATABASE_ERROR_REASONS.backupFailed,
        message:
          'The backup copy failed its integrity check and was discarded. Run db:check on the database.',
        details: { messages: integrity.messages },
      })
    renameSync(temporary, destination)
    return {
      backup: { path: destination, sizeBytes: statSync(destination).size, integrity },
    }
  } catch (error) {
    removeTemporary({ file: temporary })
    throw toDatabaseError({
      error,
      reason: DATABASE_ERROR_REASONS.backupFailed,
      message: 'The database backup failed; the database itself was not changed.',
    }).databaseError
  }
}
