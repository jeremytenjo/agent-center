import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'

export const DATABASE_ERROR_REASONS = {
  invalidPath: 'invalid_path',
  insideRepository: 'inside_repository',
  openFailed: 'open_failed',
  corrupt: 'corrupt',
  busy: 'busy',
  unsupportedFilesystem: 'unsupported_filesystem',
  closed: 'closed',
  transactionFailed: 'transaction_failed',
  migrationInvalid: 'migration_invalid',
  migrationFailed: 'migration_failed',
  migrationChecksumMismatch: 'migration_checksum_mismatch',
  newerThanCode: 'newer_than_code',
  backupFailed: 'backup_failed',
  testIsolationRequired: 'test_isolation_required',
  developmentMigrationRefused: 'development_migration_refused',
} as const

export type DatabaseErrorReason =
  (typeof DATABASE_ERROR_REASONS)[keyof typeof DATABASE_ERROR_REASONS]

/** SQLite primary result codes the database layer distinguishes. */
const SQLITE_BUSY = 5
const SQLITE_LOCKED = 6
const SQLITE_CORRUPT = 11
const SQLITE_NOTADB = 26

/**
 * A database failure with a stable reason. Messages and details describe the
 * operation and SQLite's generic error text only; they never carry bound values
 * or row contents, so they are safe to log and to return from the CLI.
 */
export class DatabaseError extends AgentCenterError {
  readonly reason: DatabaseErrorReason

  constructor(props: {
    reason: DatabaseErrorReason
    message: string
    details?: Record<string, unknown>
    cause?: unknown
  }) {
    super({
      code: ERROR_CODES.database,
      message: props.message,
      details: { reason: props.reason, ...props.details },
    })
    this.name = 'DatabaseError'
    this.reason = props.reason
    if (props.cause !== undefined) this.cause = props.cause
  }
}

export function isDatabaseError(error: unknown): error is DatabaseError {
  return error instanceof DatabaseError
}

/** True for errors raised by node:sqlite itself. */
export function isSqliteError(
  error: unknown,
): error is Error & { errcode: number; errstr: string } {
  return (
    error instanceof Error &&
    (error as { code?: unknown }).code === 'ERR_SQLITE_ERROR' &&
    typeof (error as { errcode?: unknown }).errcode === 'number'
  )
}

/**
 * Wraps a failure in a `DatabaseError`. Busy and corruption results keep their
 * own reasons wherever they happen so callers can retry or stop safely.
 */
export function toDatabaseError(props: {
  error: unknown
  reason: DatabaseErrorReason
  message: string
  details?: Record<string, unknown>
}): { databaseError: DatabaseError } {
  if (isDatabaseError(props.error)) return { databaseError: props.error }
  if (!isSqliteError(props.error))
    return {
      databaseError: new DatabaseError({
        reason: props.reason,
        message: props.message,
        details: props.details,
        cause: props.error,
      }),
    }
  const primary = props.error.errcode & 0xff
  const sqlite = { sqliteCode: props.error.errcode, sqliteError: props.error.errstr }
  if (primary === SQLITE_BUSY || primary === SQLITE_LOCKED)
    return {
      databaseError: new DatabaseError({
        reason: DATABASE_ERROR_REASONS.busy,
        message: `${props.message} Another Agent Center process is writing to the database; retry shortly.`,
        details: { ...props.details, ...sqlite },
        cause: props.error,
      }),
    }
  if (primary === SQLITE_CORRUPT || primary === SQLITE_NOTADB)
    return {
      databaseError: new DatabaseError({
        reason: DATABASE_ERROR_REASONS.corrupt,
        message: `${props.message} The database file is damaged or is not a SQLite database. It was left untouched; see docs/local-database.md to restore a backup.`,
        details: { ...props.details, ...sqlite },
        cause: props.error,
      }),
    }
  return {
    databaseError: new DatabaseError({
      reason: props.reason,
      message: `${props.message} ${props.error.errstr}.`,
      details: { ...props.details, ...sqlite },
      cause: props.error,
    }),
  }
}
