import { existsSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'

import { openDatabase } from '../../../../../core/database/openDatabase/openDatabase'
import { resolveDatabasePath } from '../../../../../core/database/resolveDatabasePath/resolveDatabasePath'

export type PublishingCheckoutSchedule = {
  /** The repository root the queued jobs belong to. */
  checkout: string
  /** A job is due, or a worker's claim expired and needs recovering. */
  due: boolean
  /** The earliest scheduled send still ahead. */
  nextAt?: string
}

/** Jobs the queue still has to finish; anything else is settled. */
const PENDING = `('scheduled','ready','recording','preparing','publishing','updating','removing')`

/**
 * Which checkouts have publishing work due, read straight from the shared
 * database without migrating it or starting a project server. The desktop
 * scheduler calls it every tick; the project server's worker does the sending.
 * A database that doesn't exist yet, or predates publishing, has nothing due.
 */
export function peekPublishingSchedule(props: {
  now?: Date
  /** An open connection, for tests; otherwise the shared database is opened for this one query. */
  database?: DatabaseSync
  databasePath?: string
}): { checkouts: PublishingCheckoutSchedule[] } {
  const now = (props.now ?? new Date()).getTime()
  const databasePath = props.databasePath ?? resolveDatabasePath({}).databasePath
  if (!props.database && !existsSync(databasePath)) return { checkouts: [] }
  const database = props.database ?? openDatabase({ databasePath }).database
  try {
    const rows = database
      .prepare(`
      SELECT checkout,
        MAX(CASE
          WHEN claim IS NULL AND due_at <= ? AND status IN ('ready','scheduled','recording') THEN 1
          WHEN lease_until IS NOT NULL AND lease_until <= ? THEN 1
          ELSE 0 END) AS due,
        MIN(CASE WHEN claim IS NULL AND due_at > ? AND status IN ('ready','scheduled') THEN due_at END) AS next_at
      FROM publishing_jobs
      WHERE status IN ${PENDING}
      GROUP BY checkout
    `)
      .all(now, now, now) as { checkout: string; due: number; next_at: number | null }[]
    return {
      checkouts: rows.map((row) => ({
        checkout: row.checkout,
        due: row.due === 1,
        ...(row.next_at === null ? {} : { nextAt: new Date(row.next_at).toISOString() }),
      })),
    }
  } catch (error) {
    if (error instanceof Error && /no such table/.test(error.message))
      return { checkouts: [] }
    throw error
  } finally {
    if (!props.database) database.close()
  }
}
