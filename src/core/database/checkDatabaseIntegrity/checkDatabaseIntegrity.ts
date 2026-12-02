import type { DatabaseSync } from 'node:sqlite'

import { isSqliteError } from '../databaseError/databaseError'

export type DatabaseIntegrity = {
  ok: boolean
  check: 'quick' | 'full'
  /** SQLite's descriptions of the problems: pages, tables and indexes, never row values. */
  messages: string[]
  foreignKeyViolations: number
}

/**
 * Runs SQLite's integrity check (`quick_check` by default, `integrity_check`
 * for a full scan) and the foreign key check. It only reads; a damaged database
 * is reported, never repaired.
 */
export function checkDatabaseIntegrity(props: {
  database: DatabaseSync
  check?: 'quick' | 'full'
  maxMessages?: number
}): { integrity: DatabaseIntegrity } {
  const check = props.check ?? 'quick'
  const limit = props.maxMessages ?? 20
  try {
    const messages = props.database
      .prepare(`PRAGMA ${check === 'full' ? 'integrity_check' : 'quick_check'}(${limit})`)
      .all()
      .map((row) => String(Object.values(row as Record<string, unknown>)[0]))
      .filter((message) => message !== 'ok')
    const foreignKeyViolations = props.database
      .prepare('PRAGMA foreign_key_check')
      .all().length
    return {
      integrity: {
        ok: messages.length === 0 && foreignKeyViolations === 0,
        check,
        messages,
        foreignKeyViolations,
      },
    }
  } catch (error) {
    if (!isSqliteError(error)) throw error
    return {
      integrity: { ok: false, check, messages: [error.errstr], foreignKeyViolations: 0 },
    }
  }
}
