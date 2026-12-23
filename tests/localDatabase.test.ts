import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { defaultUserData } from '../desktop/hostSnapshot/hostState/hostState'
import { DatabaseError } from '../src/core/database/databaseError/databaseError'
import {
  databaseSettings,
  openDatabase,
} from '../src/core/database/openDatabase/openDatabase'
import {
  assertOutsideRepository,
  resolveDatabasePath,
} from '../src/core/database/resolveDatabasePath/resolveDatabasePath'
import { runBatch } from '../src/core/database/runBatch/runBatch'
import { runTransaction } from '../src/core/database/runTransaction/runTransaction'
import { resolveUserDataDirectory } from '../src/core/storage/resolveUserDataDirectory/resolveUserDataDirectory'

const posix = process.platform !== 'win32'

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'agent-center-database-'))
  test.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

const isReason = (reason: string) => (error: unknown) =>
  error instanceof DatabaseError && error.reason === reason && error.code === 'E_DATABASE'

test('resolves agent-center.sqlite inside the platform user data folder', () => {
  const home = '/home/ada'
  assert.equal(
    resolveDatabasePath({ env: {}, platform: 'darwin', home }).databasePath,
    '/home/ada/Library/Application Support/agent-center/agent-center.sqlite',
  )
  assert.equal(
    resolveDatabasePath({ env: {}, platform: 'linux', home }).databasePath,
    '/home/ada/.config/agent-center/agent-center.sqlite',
  )
  assert.equal(
    resolveDatabasePath({ env: { XDG_CONFIG_HOME: '/xdg' }, platform: 'linux', home })
      .databasePath,
    '/xdg/agent-center/agent-center.sqlite',
  )
  assert.equal(
    resolveDatabasePath({ env: { APPDATA: 'C:\\Roaming' }, platform: 'win32', home })
      .databasePath,
    path.join('C:\\Roaming', 'agent-center', 'agent-center.sqlite'),
  )
})

test('an isolated user data profile gets its own database', () => {
  assert.equal(
    resolveDatabasePath({ env: { AGENT_CENTER_USER_DATA: '/tmp/preview-profile' } })
      .databasePath,
    '/tmp/preview-profile/agent-center.sqlite',
  )
})

test('an explicit database path wins and must be absolute', () => {
  assert.equal(
    resolveDatabasePath({
      env: {
        AGENT_CENTER_DATABASE_PATH: '/srv/db/test.sqlite',
        AGENT_CENTER_USER_DATA: '/x',
      },
    }).databasePath,
    '/srv/db/test.sqlite',
  )
  assert.throws(
    () => resolveDatabasePath({ env: { AGENT_CENTER_DATABASE_PATH: 'relative.sqlite' } }),
    isReason('invalid_path'),
  )
})

test('desktop and core agree on the user data folder', () => {
  assert.equal(defaultUserData(), resolveUserDataDirectory({}).userDataDirectory)
})

test('tests run against a temporary database, never the installation one', () => {
  const testDatabase = resolveDatabasePath({}).databasePath
  assert.ok(
    testDatabase.startsWith(tmpdir()) || testDatabase.startsWith('/private' + tmpdir()),
  )
  assert.notEqual(
    testDatabase,
    resolveDatabasePath({ env: {} }).databasePath,
    'the test database must differ from the default installation database',
  )
})

test('creates a new database with the configured settings and owner-only files', () => {
  const directory = temporaryDirectory()
  const databasePath = path.join(directory, 'nested', 'agent-center.sqlite')
  const database = openDatabase({ databasePath }).database
  database.exec('CREATE TABLE probe (id INTEGER PRIMARY KEY)')
  database.exec('INSERT INTO probe DEFAULT VALUES')
  assert.equal(
    (database.prepare('PRAGMA journal_mode').get() as { journal_mode: string })
      .journal_mode,
    'wal',
  )
  assert.equal(
    (database.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number })
      .foreign_keys,
    1,
  )
  assert.equal(
    (database.prepare('PRAGMA busy_timeout').get() as { timeout: number }).timeout,
    databaseSettings.busyTimeoutMs,
  )
  // NORMAL is 1.
  assert.equal(
    (database.prepare('PRAGMA synchronous').get() as { synchronous: number }).synchronous,
    1,
  )
  if (posix) {
    assert.equal(statSync(databasePath).mode & 0o777, 0o600)
    assert.equal(statSync(`${databasePath}-wal`).mode & 0o777, 0o600)
    assert.equal(statSync(path.dirname(databasePath)).mode & 0o777, 0o700)
  }
  database.close()
})

test('reopening an existing database keeps its data', () => {
  const databasePath = path.join(temporaryDirectory(), 'agent-center.sqlite')
  const first = openDatabase({ databasePath }).database
  first.exec("CREATE TABLE notes (body TEXT); INSERT INTO notes VALUES ('kept')")
  first.close()
  const second = openDatabase({ databasePath }).database
  assert.deepEqual(
    { ...(second.prepare('SELECT body FROM notes').get() as object) },
    {
      body: 'kept',
    },
  )
  second.close()
})

test('refuses database paths inside a repository and writes nothing there', () => {
  const repository = temporaryDirectory()
  const databasePath = path.join(repository, '.agent-center', 'agent-center.sqlite')
  assert.throws(
    () => openDatabase({ databasePath, repositoryRoot: repository }),
    isReason('inside_repository'),
  )
  assert.deepEqual(readdirSync(repository), [])
  assert.throws(
    () => assertOutsideRepository({ target: repository, repositoryRoot: repository }),
    isReason('inside_repository'),
  )
  assert.doesNotThrow(() =>
    assertOutsideRepository({
      target: path.join(path.dirname(repository), 'elsewhere.sqlite'),
      repositoryRoot: repository,
    }),
  )
  assert.throws(
    () => openDatabase({ databasePath: 'relative.sqlite' }),
    isReason('invalid_path'),
  )
})

test('a throwing transaction rolls back and rethrows the original error', () => {
  const database = openDatabase({
    databasePath: path.join(temporaryDirectory(), 'agent-center.sqlite'),
  }).database
  database.exec('CREATE TABLE items (name TEXT NOT NULL)')
  const failure = new Error('stop')
  assert.throws(
    () =>
      runTransaction({
        database,
        run: () => {
          database.prepare('INSERT INTO items VALUES (?)').run('lost')
          throw failure
        },
      }),
    (error) => error === failure,
  )
  assert.equal(database.isTransaction, false)
  assert.equal(
    (database.prepare('SELECT count(*) AS n FROM items').get() as { n: number }).n,
    0,
  )

  const committed = runTransaction({
    database,
    run: () => database.prepare('INSERT INTO items VALUES (?)').run('kept').changes,
  })
  assert.equal(committed.result, 1)
  assert.equal(
    (database.prepare('SELECT count(*) AS n FROM items').get() as { n: number }).n,
    1,
  )
  database.close()
})

test('nested transactions roll back only their savepoint', () => {
  const database = openDatabase({
    databasePath: path.join(temporaryDirectory(), 'agent-center.sqlite'),
  }).database
  database.exec('CREATE TABLE items (name TEXT NOT NULL)')
  runTransaction({
    database,
    run: () => {
      database.prepare('INSERT INTO items VALUES (?)').run('outer')
      assert.throws(() =>
        runTransaction({
          database,
          run: () => {
            database.prepare('INSERT INTO items VALUES (?)').run('inner')
            throw new Error('inner failed')
          },
        }),
      )
    },
  })
  assert.deepEqual(
    database
      .prepare('SELECT name FROM items')
      .all()
      .map((row) => (row as { name: string }).name),
    ['outer'],
  )
  database.close()
})

test('asynchronous transaction bodies are rejected and rolled back', () => {
  const database = openDatabase({
    databasePath: path.join(temporaryDirectory(), 'agent-center.sqlite'),
  }).database
  database.exec('CREATE TABLE items (name TEXT)')
  assert.throws(
    () =>
      runTransaction({
        database,
        run: () => {
          database.prepare('INSERT INTO items VALUES (?)').run('async')
          return Promise.resolve()
        },
      }),
    isReason('transaction_failed'),
  )
  assert.equal(
    (database.prepare('SELECT count(*) AS n FROM items').get() as { n: number }).n,
    0,
  )
  database.close()
})

test('batched writes are all-or-nothing and errors omit bound values', () => {
  const database = openDatabase({
    databasePath: path.join(temporaryDirectory(), 'agent-center.sqlite'),
  }).database
  database.exec('CREATE TABLE secrets (value TEXT NOT NULL UNIQUE)')
  assert.equal(
    runBatch({
      database,
      sql: 'INSERT INTO secrets (value) VALUES (?)',
      rows: [['alpha'], ['beta']],
    }).changes,
    2,
  )
  assert.equal(
    runBatch({
      database,
      sql: 'INSERT INTO secrets (value) VALUES (:value)',
      rows: [{ value: 'gamma' }],
    }).changes,
    1,
  )
  let caught: unknown
  try {
    runBatch({
      database,
      sql: 'INSERT INTO secrets (value) VALUES (?)',
      rows: [['private-token-1'], ['alpha']],
    })
  } catch (error) {
    caught = error
  }
  assert.ok(isReason('transaction_failed')(caught))
  const serialized = JSON.stringify((caught as DatabaseError).toJSON())
  assert.doesNotMatch(serialized, /private-token-1|alpha/)
  assert.doesNotMatch((caught as DatabaseError).message, /private-token-1|alpha/)
  assert.equal(
    (database.prepare('SELECT count(*) AS n FROM secrets').get() as { n: number }).n,
    3,
  )
  database.close()
})

test('foreign keys are enforced on every connection', () => {
  const database = openDatabase({
    databasePath: path.join(temporaryDirectory(), 'agent-center.sqlite'),
  }).database
  database.exec(`
    CREATE TABLE parents (id INTEGER PRIMARY KEY);
    CREATE TABLE children (id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL REFERENCES parents(id));
  `)
  assert.throws(
    () =>
      runTransaction({
        database,
        run: () =>
          database.prepare('INSERT INTO children (parent_id) VALUES (?)').run(42),
      }),
    isReason('transaction_failed'),
  )
  database.close()
})

test('a second writer waits for the busy timeout and then reports busy', () => {
  const databasePath = path.join(temporaryDirectory(), 'agent-center.sqlite')
  const first = openDatabase({ databasePath }).database
  const second = openDatabase({ databasePath, busyTimeoutMs: 50 }).database
  first.exec('CREATE TABLE counter (n INTEGER)')
  first.exec('BEGIN IMMEDIATE')
  first.exec('INSERT INTO counter VALUES (1)')
  // Readers keep working while a write is in progress (WAL).
  assert.equal(
    (second.prepare('SELECT count(*) AS n FROM counter').get() as { n: number }).n,
    0,
  )
  const started = Date.now()
  assert.throws(
    () =>
      runTransaction({
        database: second,
        run: () => second.exec('INSERT INTO counter VALUES (2)'),
      }),
    isReason('busy'),
  )
  assert.ok(Date.now() - started >= 40, 'the busy timeout is honoured')
  first.exec('COMMIT')
  runTransaction({
    database: second,
    run: () => second.exec('INSERT INTO counter VALUES (2)'),
  })
  assert.equal(
    (first.prepare('SELECT count(*) AS n FROM counter').get() as { n: number }).n,
    2,
  )
  first.close()
  second.close()
  assert.ok(existsSync(databasePath))
})
