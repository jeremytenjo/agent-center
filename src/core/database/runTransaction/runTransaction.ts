import type { DatabaseSync } from 'node:sqlite'

import {
  DATABASE_ERROR_REASONS,
  DatabaseError,
  isSqliteError,
  toDatabaseError,
} from '../databaseError/databaseError'

export type TransactionMode = 'deferred' | 'immediate' | 'exclusive'

const savepointDepth = new WeakMap<DatabaseSync, number>()

/**
 * Runs `props.run` in one transaction and commits only if it returns. A thrown
 * error rolls everything back. Writes default to `immediate`, which takes the
 * write lock up front so two processes cannot deadlock upgrading a read. A call
 * inside another transaction becomes a savepoint, so helpers compose.
 *
 * `run` must be synchronous: holding SQLite's write lock across an `await`
 * would block every other Agent Center process.
 */
export function runTransaction<Result>(props: {
  database: DatabaseSync
  mode?: TransactionMode
  run: () => Result
}): { result: Result } {
  const nested = props.database.isTransaction
  const depth = (savepointDepth.get(props.database) ?? 0) + 1
  const savepoint = `agent_center_savepoint_${depth}`
  try {
    if (nested) props.database.exec(`SAVEPOINT ${savepoint}`)
    else props.database.exec(`BEGIN ${(props.mode ?? 'immediate').toUpperCase()}`)
  } catch (error) {
    throw toDatabaseError({
      error,
      reason: DATABASE_ERROR_REASONS.transactionFailed,
      message: 'Could not start a database transaction.',
    }).databaseError
  }
  savepointDepth.set(props.database, depth)
  try {
    const result = props.run()
    if (result instanceof Promise) {
      // Keep the rejection handled; the transaction is rolled back below.
      result.catch(() => undefined)
      throw new DatabaseError({
        reason: DATABASE_ERROR_REASONS.transactionFailed,
        message: 'Database transactions must be synchronous; do not await inside one.',
      })
    }
    if (nested) props.database.exec(`RELEASE ${savepoint}`)
    else props.database.exec('COMMIT')
    return { result }
  } catch (error) {
    // SQLite may already have rolled back on some errors (for example a full disk).
    if (props.database.isTransaction) {
      if (nested) props.database.exec(`ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`)
      else props.database.exec('ROLLBACK')
    }
    if (isSqliteError(error))
      throw toDatabaseError({
        error,
        reason: DATABASE_ERROR_REASONS.transactionFailed,
        message: 'The database transaction failed and was rolled back.',
      }).databaseError
    throw error
  } finally {
    savepointDepth.set(props.database, depth - 1)
  }
}
