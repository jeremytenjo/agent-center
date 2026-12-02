import assert from 'node:assert/strict'
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
  closeSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import {
  backupDatabase,
  defaultBackupPath,
} from '../src/core/database/backupDatabase/backupDatabase'
import { checkDatabaseIntegrity } from '../src/core/database/checkDatabaseIntegrity/checkDatabaseIntegrity'
import { DatabaseError } from '../src/core/database/databaseError/databaseError'
import { inspectDatabase } from '../src/core/database/inspectDatabase/inspectDatabase'
import { migrateDatabase } from '../src/core/database/migrateDatabase/migrateDatabase'
import { openDatabase } from '../src/core/database/openDatabase/openDatabase'

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'agent-center-backup-'))
  test.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

const isReason = (reason: string) => (error: unknown) =>
  error instanceof DatabaseError && error.reason === reason

const rows = (props: { database: DatabaseSync }) =>
  (props.database.prepare('SELECT count(*) AS n FROM events').get() as { n: number }).n

test('a backup taken while writes sit in the WAL contains them', async () => {
  const directory = temporaryDirectory()
  const databasePath = path.join(directory, 'agent-center.sqlite')
  const database = openDatabase({ databasePath }).database
  // Keep every committed page in the WAL so the main file alone is stale.
  database.exec('PRAGMA wal_autocheckpoint = 0')
  database.exec('CREATE TABLE events (id INTEGER PRIMARY KEY, body TEXT)')
  const insert = database.prepare('INSERT INTO events (body) VALUES (?)')
  Array.from({ length: 500 }, (_, index) => index).forEach((index) =>
    insert.run(`event ${index}`),
  )
  assert.ok(statSync(`${databasePath}-wal`).size > 0)

  // Copying only the main file loses the WAL contents.
  const naive = path.join(directory, 'naive.sqlite')
  copyFileSync(databasePath, naive)
  const naiveCopy = new DatabaseSync(naive)
  assert.equal(
    naiveCopy.prepare("SELECT name FROM sqlite_schema WHERE name = 'events'").get(),
    undefined,
  )
  naiveCopy.close()

  // Another connection's uncommitted write is not part of the backup.
  const writer = openDatabase({ databasePath }).database
  writer.exec("BEGIN IMMEDIATE; INSERT INTO events (body) VALUES ('uncommitted')")

  const destination = path.join(directory, 'backups', 'copy.sqlite')
  const result = (await backupDatabase({ database, destination })).backup
  writer.exec('ROLLBACK')
  writer.close()
  assert.equal(result.path, destination)
  assert.equal(result.integrity.ok, true)
  assert.ok(result.sizeBytes > 0)
  assert.equal(existsSync(`${destination}.partial`), false)
  assert.equal(existsSync(`${destination}-wal`), false, 'the backup is a single file')
  if (process.platform !== 'win32')
    assert.equal(statSync(destination).mode & 0o777, 0o600)
  const copy = new DatabaseSync(destination, { readOnly: true })
  assert.equal(rows({ database: copy }), 500)
  copy.close()
  assert.equal(rows({ database }), 500, 'the source is unchanged')
  database.close()
})

test('backups never overwrite a file or land inside a repository', async () => {
  const directory = temporaryDirectory()
  const database = openDatabase({
    databasePath: path.join(directory, 'agent-center.sqlite'),
  }).database
  const existing = path.join(directory, 'existing.sqlite')
  writeFileSync(existing, 'keep me')
  await assert.rejects(
    backupDatabase({ database, destination: existing }),
    isReason('backup_failed'),
  )
  assert.equal(readFileSync(existing, 'utf8'), 'keep me')
  const repository = temporaryDirectory()
  await assert.rejects(
    backupDatabase({
      database,
      destination: path.join(repository, 'backup.sqlite'),
      repositoryRoot: repository,
    }),
    isReason('inside_repository'),
  )
  assert.equal(existsSync(path.join(repository, 'backup.sqlite')), false)
  database.close()
})

test('the default backup goes to a timestamped file beside the database', async () => {
  const directory = temporaryDirectory()
  const databasePath = path.join(directory, 'agent-center.sqlite')
  assert.equal(
    defaultBackupPath({ databasePath, now: new Date('2026-12-02T10:20:30.400Z') })
      .backupPath,
    path.join(directory, 'backups', 'agent-center-2026-12-02T10-20-30-400Z.sqlite'),
  )
  const database = openDatabase({ databasePath }).database
  const result = (await backupDatabase({ database })).backup
  assert.equal(path.dirname(result.path), path.join(realpathSync(directory), 'backups'))
  database.close()
})

test('integrity checks pass for a healthy database and report damage without repairing', () => {
  const directory = temporaryDirectory()
  const databasePath = path.join(directory, 'agent-center.sqlite')
  const database = openDatabase({ databasePath }).database
  database.exec(
    'CREATE TABLE events (id INTEGER PRIMARY KEY, body TEXT); CREATE INDEX events_body ON events(body)',
  )
  const insert = database.prepare('INSERT INTO events (body) VALUES (?)')
  Array.from({ length: 2000 }, (_, index) => index).forEach((index) =>
    insert.run(`event body ${index}`),
  )
  assert.deepEqual(checkDatabaseIntegrity({ database, check: 'full' }).integrity, {
    ok: true,
    check: 'full',
    messages: [],
    foreignKeyViolations: 0,
  })
  database.close()

  // Damage pages in the middle of the file.
  const descriptor = openSync(databasePath, 'r+')
  writeSync(descriptor, Buffer.alloc(4096 * 3, 0x5a), 0, 4096 * 3, 4096 * 3)
  closeSync(descriptor)
  const damaged = readFileSync(databasePath)

  const health = inspectDatabase({ databasePath, check: 'full' }).health
  assert.ok(
    health.status === 'unhealthy' || health.status === 'unavailable',
    health.status,
  )
  if (health.integrity) assert.equal(health.integrity.ok, false)
  assert.deepEqual(
    readFileSync(databasePath),
    damaged,
    'inspection does not change the file',
  )
})

test('a file that is not a database is reported as corrupt and left untouched', () => {
  const directory = temporaryDirectory()
  const databasePath = path.join(directory, 'agent-center.sqlite')
  const garbage = Buffer.from('this is not a sqlite database '.repeat(400))
  writeFileSync(databasePath, garbage)
  assert.throws(
    () => openDatabase({ databasePath }),
    (error) =>
      isReason('corrupt')(error) &&
      /left untouched/.test((error as DatabaseError).message),
  )
  assert.deepEqual(readFileSync(databasePath), garbage)
  const health = inspectDatabase({ databasePath }).health
  assert.equal(health.status, 'unavailable')
  assert.equal(health.error?.reason, 'corrupt')
  assert.deepEqual(readFileSync(databasePath), garbage)
})

test('health reports settings, runtime, FTS5 and migrations without creating or migrating', () => {
  const directory = temporaryDirectory()
  const databasePath = path.join(directory, 'agent-center.sqlite')
  assert.equal(inspectDatabase({ databasePath }).health.status, 'missing')
  assert.equal(existsSync(databasePath), false, 'inspection never creates the database')

  const schema = {
    owner: 'sample',
    description: 'sample',
    migrations: [
      { version: 1, name: 'one', sql: 'CREATE TABLE one (id INTEGER)' },
      { version: 2, name: 'two', sql: 'CREATE TABLE two (id INTEGER)' },
    ],
  }
  const database = openDatabase({ databasePath }).database
  migrateDatabase({
    database,
    schemas: [{ ...schema, migrations: schema.migrations.slice(0, 1) }],
  })
  database.close()

  const pending = inspectDatabase({ databasePath, schemas: [schema] }).health
  assert.equal(pending.status, 'needs_migration')
  assert.equal(pending.migrations[0]?.pending, 1)
  assert.deepEqual(pending.settings, {
    journalMode: 'wal',
    foreignKeys: true,
    busyTimeoutMs: 5000,
    synchronous: 1,
  })
  assert.equal(pending.fts5, true)
  assert.equal(pending.runtime.node, process.versions.node)
  assert.match(pending.runtime.sqlite ?? '', /^3\./)
  assert.equal(inspectDatabase({ databasePath, schemas: [] }).health.status, 'healthy')
})
