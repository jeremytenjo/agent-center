import type { DatabaseSync, SQLInputValue } from 'node:sqlite'

import { runTransaction } from '../runTransaction/runTransaction'

export type BatchRow = SQLInputValue[] | Record<string, SQLInputValue>

/**
 * Runs one parameterized statement for every row in a single short
 * transaction: all rows are written or none are. Values are always bound,
 * never interpolated into SQL.
 */
export function runBatch(props: {
  database: DatabaseSync
  sql: string
  rows: BatchRow[]
}): { changes: number } {
  return {
    changes: runTransaction({
      database: props.database,
      run: () => {
        const statement = props.database.prepare(props.sql)
        return props.rows
          .map((row) => (Array.isArray(row) ? statement.run(...row) : statement.run(row)))
          .reduce((total, outcome) => total + Number(outcome.changes), 0)
      },
    }).result,
  }
}
