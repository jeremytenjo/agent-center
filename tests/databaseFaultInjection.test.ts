import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import {
  closeAllDatabases,
  closeDatabase,
  getDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'
import {
  DATABASE_ERROR_REASONS,
  isDatabaseError,
} from '../src/core/database/databaseError/databaseError'
import type { DatabaseSchema } from '../src/core/database/databaseSchemas/databaseSchemas'
import { migrateDatabase } from '../src/core/database/migrateDatabase/migrateDatabase'
import { openDatabase } from '../src/core/database/openDatabase/openDatabase'
import { createInitiative } from '../src/modules/handoffs/core/initiatives/initiatives'
import { setupManager } from './helpers/fakeHandoffRuntime'
import { createTempRepository } from './helpers/fixtures'

/**
 * Fault injection for the local database, on synthetic files only: a process
 * killed in the middle of a migration or its backup, a disk that fills up
 * during a migration and during a handoff write, and a backup location that
 * cannot be written. After every fault the file must pass SQLite's integrity
 * check, hold either the old or the new schema version and never a mixture,
 * and upgrade normally on the next open.
 */

const repository = path.resolve(import.meta.dirname, '..')
const ROWS = 200_000

const v1 = {
  version: 1,
  name: 'rows',
  sql: 'CREATE TABLE fault_rows (id INTEGER PRIMARY KEY, body TEXT NOT NULL);',
}
// Heavy enough to take a measurable time on a few hundred thousand rows.
const v2 = {
  version: 2,
  name: 'copy and index',
  sql: `
    CREATE TABLE fault_copy AS SELECT id, body || body AS body FROM fault_rows;
    CREATE INDEX fault_copy_body ON fault_copy(body);
    ALTER TABLE fault_rows ADD COLUMN migrated INTEGER NOT NULL DEFAULT 1;
  `,
}
const schemaV1: DatabaseSchema = {
  owner: 'faults',
  description: 'Faults.',
  migrations: [v1],
}
const schemaV2: DatabaseSchema = {
  owner: 'faults',
  description: 'Faults.',
  migrations: [v1, v2],
}

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'agent-center-faults-'))
  test.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

/** A v1 database with ROWS rows, checkpointed into one file. */
function seededDatabase(directory: string): string {
  const databasePath = path.join(directory, 'seed.sqlite')
  const { database } = getDatabase({ databasePath, schemas: [schemaV1] })
  database.exec(`
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${ROWS})
    INSERT INTO fault_rows (id, body) SELECT i, printf('%0100d', i) FROM n;
  `)
  closeDatabase({ databasePath })
  return databasePath
}

/** What the file holds after a fault, checked with a plain connection. */
function inspect(databasePath: string): {
  integrity: string
  version: number
  copyTable: boolean
  copyRows: number | null
  index: boolean
  migratedColumn: boolean
} {
  const database = new DatabaseSync(databasePath)
  try {
    const integrity = String(
      (database.prepare('PRAGMA integrity_check').get() as Record<string, unknown>)
        .integrity_check,
    )
    const version = Number(
      (
        database
          .prepare(
            "SELECT MAX(version) AS version FROM agent_center_migrations WHERE owner = 'faults'",
          )
          .get() as { version: number }
      ).version,
    )
    const has = (type: string, name: string) =>
      Boolean(
        database
          .prepare('SELECT 1 FROM sqlite_schema WHERE type = ? AND name = ?')
          .get(type, name),
      )
    const copyTable = has('table', 'fault_copy')
    const copyRows = copyTable
      ? Number(
          (
            database.prepare('SELECT COUNT(*) AS count FROM fault_copy').get() as {
              count: number
            }
          ).count,
        )
      : null
    const migratedColumn = (
      database.prepare('PRAGMA table_info(fault_rows)').all() as { name: string }[]
    ).some((column) => column.name === 'migrated')
    return {
      integrity,
      version,
      copyTable,
      copyRows,
      index: has('index', 'fault_copy_body'),
      migratedColumn,
    }
  } finally {
    database.close()
  }
}

/** Either the whole of v1 or the whole of v2, never part of v2. */
function assertWholeVersion(state: ReturnType<typeof inspect>, label: string): void {
  assert.equal(state.integrity, 'ok', label)
  if (state.version === 1)
    assert.deepEqual(
      [state.copyTable, state.index, state.migratedColumn],
      [false, false, false],
      `${label}: v1 holds nothing of v2`,
    )
  else {
    assert.equal(state.version, 2, label)
    assert.deepEqual(
      [state.copyRows, state.index, state.migratedColumn],
      [ROWS, true, true],
      `${label}: v2 is complete`,
    )
  }
}

const CHILD = `
import { getDatabase } from ${JSON.stringify(path.join(repository, 'src/core/database/databaseConnection/databaseConnection.ts'))}
const v1 = ${JSON.stringify(v1)}
const v2 = ${JSON.stringify(v2)}
process.stdout.write('start\\n')
getDatabase({
  databasePath: process.env.FAULT_DATABASE,
  schemas: [{ owner: 'faults', description: 'Faults.', migrations: [v1, v2] }],
})
process.stdout.write('done\\n')
`

/** Starts a process that migrates the file to v2 and kills it `delayMs` after it starts. */
async function killDuringMigration(props: {
  databasePath: string
  script: string
  delayMs: number
}): Promise<{ finished: boolean }> {
  const child = spawn(process.execPath, ['--import', 'tsx', props.script], {
    cwd: repository,
    env: { ...process.env, FAULT_DATABASE: props.databasePath },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  let errors = ''
  child.stderr.on('data', (chunk) => (errors += String(chunk)))
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  await new Promise<void>((resolve, reject) => {
    child.stdout.on('data', (chunk) => {
      output += String(chunk)
      if (output.includes('start')) resolve()
    })
    child.once('exit', (code) => {
      if (!output.includes('start'))
        reject(new Error(`The migrating process exited first (${code}): ${errors}`))
    })
  })
  await new Promise((resolve) => setTimeout(resolve, props.delayMs))
  child.kill('SIGKILL')
  await exited
  return { finished: output.includes('done') }
}

test('a process killed during a migration or its backup leaves a whole version that upgrades on the next open', async (t) => {
  const directory = temporaryDirectory()
  const seed = seededDatabase(directory)
  const script = path.join(directory, 'migrate.mts')
  writeFileSync(script, CHILD)
  const delays = [0, 10, 25, 50, 100, 150, 250, 400, 700, 1_200]
  const outcomes: {
    delayMs: number
    finished: boolean
    version: number
    partial: boolean
  }[] = []
  for (const delayMs of delays) {
    const folder = path.join(directory, `kill-${delayMs}`)
    mkdirSync(folder)
    const databasePath = path.join(folder, 'agent-center.sqlite')
    copyFileSync(seed, databasePath)
    const { finished } = await killDuringMigration({ databasePath, script, delayMs })
    const state = inspect(databasePath)
    assertWholeVersion(state, `killed after ${delayMs} ms`)
    const backups = existsSync(path.join(folder, 'backups'))
      ? readdirSync(path.join(folder, 'backups'))
      : []
    // An interrupted copy keeps its .partial name (and SQLite's journal for
    // it): it never looks like a backup.
    assert.ok(
      backups.every(
        (name) =>
          /^pre-migration-.*\.sqlite$/.test(name) ||
          /^pre-migration-.*\.sqlite\.partial(-journal|-wal|-shm)?$/.test(name),
      ),
      backups.join(', '),
    )
    for (const name of backups.filter((item) => item.endsWith('.sqlite'))) {
      const copy = new DatabaseSync(path.join(folder, 'backups', name), {
        readOnly: true,
      })
      assert.equal(
        String(
          (copy.prepare('PRAGMA integrity_check').get() as Record<string, unknown>)
            .integrity_check,
        ),
        'ok',
      )
      copy.close()
    }
    outcomes.push({
      delayMs,
      finished,
      version: state.version,
      partial: backups.some((name) => name.includes('.partial')),
    })

    // The next open finishes the upgrade, after its own backup when needed.
    getDatabase({ databasePath, schemas: [schemaV2] })
    closeDatabase({ databasePath })
    assertWholeVersion(inspect(databasePath), `reopened after ${delayMs} ms`)
    assert.equal(inspect(databasePath).version, 2)
    if (state.version === 1)
      assert.ok(
        readdirSync(path.join(folder, 'backups')).some((name) =>
          name.endsWith('.sqlite'),
        ),
        'a complete backup precedes the finished upgrade',
      )
  }
  t.diagnostic(JSON.stringify(outcomes))
  // The faults really landed before the upgrade finished, not only after it.
  assert.ok(
    outcomes.some((outcome) => !outcome.finished && outcome.version === 1),
    JSON.stringify(outcomes),
  )
})

test('a disk that fills up during a migration rolls it back and changes nothing', () => {
  const directory = temporaryDirectory()
  const databasePath = path.join(directory, 'agent-center.sqlite')
  copyFileSync(seededDatabase(directory), databasePath)
  const { database } = openDatabase({ databasePath })
  try {
    // SQLITE_FULL once the file would grow past its current size: the same
    // error SQLite raises when the disk itself is full.
    const pages = Number(
      (database.prepare('PRAGMA page_count').get() as { page_count: number }).page_count,
    )
    database.exec(`PRAGMA max_page_count = ${pages + 8}`)
    assert.throws(
      () => migrateDatabase({ database, schemas: [schemaV2] }),
      (error: unknown) =>
        isDatabaseError(error) &&
        error.reason === DATABASE_ERROR_REASONS.migrationFailed &&
        /full/i.test(
          String((error.cause as Error | undefined)?.message ?? error.message),
        ),
    )
  } finally {
    database.close()
  }
  assertWholeVersion(inspect(databasePath), 'after the disk filled')
  assert.equal(inspect(databasePath).version, 1)

  // With room again, the same file upgrades normally.
  getDatabase({ databasePath, schemas: [schemaV2] })
  closeDatabase({ databasePath })
  assert.equal(inspect(databasePath).version, 2)
  assertWholeVersion(inspect(databasePath), 'after the retry')
})

test('a disk that fills up during a handoff write keeps every record whole', async () => {
  const fixture = await createTempRepository()
  const { root } = fixture
  try {
    const { manager } = await setupManager({ root })
    const { database } = getDatabase({})
    const count = (table: string) =>
      Number(
        (
          database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {
            count: number
          }
        ).count,
      )
    const pages = Number(
      (database.prepare('PRAGMA page_count').get() as { page_count: number }).page_count,
    )
    database.exec(`PRAGMA max_page_count = ${pages}`)
    let failure: unknown = null
    let created = 0
    try {
      for (let attempt = 0; attempt < 2_000 && !failure; attempt++) {
        const before = {
          initiatives: count('initiatives'),
          events: count('handoff_events'),
        }
        try {
          await createInitiative({
            root,
            input: {
              managerConversationId: manager.id,
              title: `Fill ${attempt}`,
              objective: 'x'.repeat(1_500),
              scope: { scope: 'y'.repeat(1_500) },
            },
          })
          created++
        } catch (error) {
          failure = error
          // The failed write left no part of itself behind.
          assert.deepEqual(
            {
              initiatives: count('initiatives'),
              events: count('handoff_events'),
            },
            before,
          )
        }
      }
    } finally {
      database.exec('PRAGMA max_page_count = 1073741823')
    }
    assert.ok(failure, `the disk never filled after ${created} initiatives`)
    assert.match(
      String((failure as Error).message) + String((failure as Error).cause ?? ''),
      /full/i,
    )
    assert.equal(
      String(
        (database.prepare('PRAGMA integrity_check').get() as Record<string, unknown>)
          .integrity_check,
      ),
      'ok',
    )
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), [])
    // With room again, writes and reads carry on.
    await createInitiative({
      root,
      input: {
        managerConversationId: manager.id,
        title: 'After the disk had room',
        objective: 'Carry on.',
        scope: { scope: 'Carry on.' },
      },
    })
    assert.equal(count('initiatives'), created + 1)
  } finally {
    await fixture.cleanup()
  }
})

test('a backup that cannot be written stops the migration before it changes anything', () => {
  const directory = temporaryDirectory()
  const databasePath = path.join(directory, 'agent-center.sqlite')
  copyFileSync(seededDatabase(directory), databasePath)
  // A file where the backups folder belongs, so the copy cannot be written.
  writeFileSync(path.join(directory, 'backups'), 'not a folder')
  assert.throws(
    () => getDatabase({ databasePath, schemas: [schemaV2] }),
    (error: unknown) =>
      isDatabaseError(error) && error.reason === DATABASE_ERROR_REASONS.backupFailed,
  )
  closeAllDatabases()
  assertWholeVersion(inspect(databasePath), 'after the failed backup')
  assert.equal(inspect(databasePath).version, 1)
})
