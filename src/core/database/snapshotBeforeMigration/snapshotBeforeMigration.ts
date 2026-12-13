import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

import { DATABASE_ERROR_REASONS, toDatabaseError } from '../databaseError/databaseError'

/**
 * Before pending migrations change a database that already holds migrated data,
 * writes a consistent copy beside it (`backups/pre-migration-<time>.sqlite`)
 * with `VACUUM INTO`, which reads committed WAL pages and runs synchronously
 * inside the opening call. A new, empty database is not copied. If the copy
 * cannot be written the migration does not run, so a schema change never
 * happens without a way back. Copies are kept; nothing here deletes a backup.
 */
export function snapshotBeforeMigration(props: {
  database: DatabaseSync
  databasePath: string
  pending: { owner: string; versions: number[] }[]
  now?: Date
}): { snapshot?: string } {
  if (props.pending.length === 0) return {}
  const ledger = props.database
    .prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?")
    .get('agent_center_migrations')
  if (!ledger) return {}
  const applied = props.database
    .prepare('SELECT COUNT(*) AS count FROM agent_center_migrations')
    .get() as { count: number }
  if (applied.count === 0) return {}
  const stamp = (props.now ?? new Date()).toISOString().replace(/[:.]/g, '-')
  const directory = path.join(path.dirname(props.databasePath), 'backups')
  const snapshot = path.join(directory, `pre-migration-${stamp}.sqlite`)
  const partial = `${snapshot}.partial`
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    rmSync(partial, { force: true })
    props.database.prepare('VACUUM INTO ?').run(partial)
    if (process.platform !== 'win32') chmodSync(partial, 0o600)
    if (existsSync(snapshot)) throw new Error('A backup with this name already exists.')
    renameSync(partial, snapshot)
  } catch (error) {
    // Best effort: a failed cleanup must not hide why the backup failed.
    try {
      rmSync(partial, { force: true })
    } catch {
      /* The reported failure below is the one that matters. */
    }
    throw toDatabaseError({
      error,
      reason: DATABASE_ERROR_REASONS.backupFailed,
      message:
        'Could not back up the database before applying migrations, so no migration was applied.',
      details: { pending: props.pending },
    }).databaseError
  }
  return { snapshot }
}
