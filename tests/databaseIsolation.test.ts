import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { promisify } from 'node:util'

import { backupDatabase } from '../src/core/database/backupDatabase/backupDatabase'
import {
  closeDatabase,
  getDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'
import { DatabaseError } from '../src/core/database/databaseError/databaseError'
import {
  assertDevelopmentMigrationAllowed,
  assertTestIsolation,
  detectTestProcess,
  isDevelopmentCheckout,
} from '../src/core/database/databaseIsolation/databaseIsolation'
import type { DatabaseSchema } from '../src/core/database/databaseSchemas/databaseSchemas'
import { databaseFileName } from '../src/core/database/resolveDatabasePath/resolveDatabasePath'

const execFileAsync = promisify(execFile)
const repository = path.resolve(import.meta.dirname, '..')

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'agent-center-isolation-'))
  test.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

const isReason = (reason: string) => (error: unknown) =>
  error instanceof DatabaseError && error.reason === reason

/** A synthetic home whose "installation database" is a throwaway path. */
function syntheticPrimary(props: { home: string }): { primary: string } {
  return {
    primary: path.join(
      props.home,
      'Library',
      'Application Support',
      'agent-center',
      databaseFileName,
    ),
  }
}

test('every test runner this repository uses is recognized', () => {
  const none: { env: NodeJS.ProcessEnv; argv: string[]; execArgv: string[] } = {
    env: {},
    argv: ['node', 'server.js'],
    execArgv: [],
  }
  assert.equal(detectTestProcess(none).test, false)
  const cases: [Partial<typeof none>, string][] = [
    [{ env: { AGENT_CENTER_TEST: '1' } }, 'AGENT_CENTER_TEST'],
    [{ env: { NODE_TEST_CONTEXT: 'child-v8' } }, 'NODE_TEST_CONTEXT'],
    [{ env: { VITEST: 'true' } }, 'VITEST'],
    [{ env: { TEST_WORKER_INDEX: '0' } }, 'TEST_WORKER_INDEX'],
    [{ env: { npm_lifecycle_event: 'test:e2e' } }, 'npm_lifecycle_event'],
    [{ execArgv: ['--test'] }, '--test'],
    [{ argv: ['node', 'tests/handoffRecovery.test.ts'] }, 'test file'],
  ]
  cases.forEach(([override, signal]) =>
    assert.equal(detectTestProcess({ ...none, ...override }).signal, signal),
  )
  assert.equal(
    detectTestProcess({ ...none, env: { npm_lifecycle_event: 'dev' } }).test,
    false,
  )
})

test('a test process is refused the installation database and its intake', () => {
  const home = temporaryDirectory()
  const { primary } = syntheticPrimary({ home })
  const env = { NODE_TEST_CONTEXT: 'child-v8' }
  assert.throws(
    () => assertTestIsolation({ target: primary, fileName: databaseFileName, env, home }),
    isReason('test_isolation_required'),
  )
  assert.throws(
    () =>
      assertTestIsolation({
        target: path.join(path.dirname(primary), 'activity-ingestion.sqlite'),
        fileName: 'activity-ingestion.sqlite',
        env,
        home,
      }),
    isReason('test_isolation_required'),
  )
  // An isolated file passes, and a non-test process is unaffected.
  assertTestIsolation({
    target: path.join(home, 'isolated', databaseFileName),
    fileName: databaseFileName,
    env,
    home,
  })
  assertTestIsolation({
    target: primary,
    fileName: databaseFileName,
    env: {},
    argv: ['node', 'server.js'],
    execArgv: [],
    home,
  })
  assert.equal(existsSync(primary), false)
})

test('a test started without setupTestEnv fails before creating any database', async () => {
  const home = temporaryDirectory()
  const { primary } = syntheticPrimary({ home })
  // No isolation variables at all, as when a test file is run on its own.
  // HOME points at a synthetic folder, so even a failure of the guard could
  // never reach the real installation database.
  const env = {
    PATH: process.env.PATH ?? '',
    HOME: home,
    NODE_TEST_CONTEXT: 'child-v8',
  }
  const result = await execFileAsync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
        import { getDatabase } from './src/core/database/databaseConnection/databaseConnection.ts'
        try {
          getDatabase({})
          console.log('opened')
        } catch (error) {
          console.log(error.reason)
        }
      `,
    ],
    { cwd: repository, env },
  )
  assert.equal(result.stdout.trim(), 'test_isolation_required')
  assert.equal(existsSync(primary), false)
  assert.equal(existsSync(path.dirname(primary)), false)
})

test('child processes inherit the isolated database configuration', async () => {
  assert.ok(process.env.AGENT_CENTER_DATABASE_PATH)
  assert.equal(process.env.AGENT_CENTER_TEST, '1')
  const result = await execFileAsync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
        import { resolveDatabasePath } from './src/core/database/resolveDatabasePath/resolveDatabasePath.ts'
        console.log(resolveDatabasePath({}).databasePath)
      `,
    ],
    { cwd: repository, env: process.env },
  )
  assert.equal(result.stdout.trim(), process.env.AGENT_CENTER_DATABASE_PATH)
})

test('a development checkout does not migrate the primary database by itself', () => {
  const home = temporaryDirectory()
  const { primary } = syntheticPrimary({ home })
  const checkout = path.join(home, 'Dev', 'agent-center')
  mkdirSync(path.join(checkout, '.git'), { recursive: true })
  const snapshot = path.join(path.dirname(primary), 'host', 'snapshots', 'abc123')
  mkdirSync(path.join(snapshot, '.git'), { recursive: true })
  const pending = [{ owner: 'handoffs', versions: [6] }]
  const base = { databasePath: primary, fileName: databaseFileName, env: {}, home }

  assert.equal(
    isDevelopmentCheckout({ env: {}, home, codeHome: checkout }).development,
    true,
  )
  assert.equal(
    isDevelopmentCheckout({ env: {}, home, codeHome: snapshot }).development,
    false,
  )
  assert.throws(
    () => assertDevelopmentMigrationAllowed({ ...base, pending, codeHome: checkout }),
    (error: unknown) =>
      isReason('development_migration_refused')(error) &&
      (error as Error).message.includes('handoffs v6'),
  )
  // The host snapshot, the explicit command, the opt-in variable, an isolated
  // profile and an up-to-date database are all allowed.
  assertDevelopmentMigrationAllowed({ ...base, pending, codeHome: snapshot })
  assertDevelopmentMigrationAllowed({ ...base, pending, codeHome: checkout, allow: true })
  assertDevelopmentMigrationAllowed({
    ...base,
    pending,
    codeHome: checkout,
    env: { AGENT_CENTER_ALLOW_DEVELOPMENT_MIGRATIONS: '1' },
  })
  assertDevelopmentMigrationAllowed({
    ...base,
    databasePath: path.join(home, 'profile', databaseFileName),
    pending,
    codeHome: checkout,
  })
  assertDevelopmentMigrationAllowed({ ...base, pending: [], codeHome: checkout })
})

const schemaV1: DatabaseSchema = {
  owner: 'isolation-fixture',
  description: 'Fixture rows',
  migrations: [
    {
      version: 1,
      name: 'create parents and children',
      sql: `CREATE TABLE parents (id TEXT PRIMARY KEY) STRICT;
            CREATE TABLE children (id TEXT PRIMARY KEY, parent_id TEXT NOT NULL REFERENCES parents(id)) STRICT;`,
    },
  ],
}
const schemaV2: DatabaseSchema = {
  ...schemaV1,
  migrations: [
    ...schemaV1.migrations,
    {
      version: 2,
      name: 'index children',
      sql: 'CREATE INDEX children_by_parent ON children(parent_id)',
    },
  ],
}

test('a populated database is backed up before pending migrations run', () => {
  const directory = temporaryDirectory()
  const databasePath = path.join(directory, databaseFileName)
  const first = getDatabase({ databasePath, schemas: [schemaV1] }).database
  // A brand-new database has nothing worth copying.
  assert.equal(existsSync(path.join(directory, 'backups')), false)
  first.prepare('INSERT INTO parents (id) VALUES (?)').run('p1')
  first.prepare('INSERT INTO children (id, parent_id) VALUES (?, ?)').run('c1', 'p1')
  closeDatabase({ databasePath })

  getDatabase({ databasePath, schemas: [schemaV2] })
  closeDatabase({ databasePath })
  const backups = readdirSync(path.join(directory, 'backups'))
  assert.equal(backups.length, 1)
  assert.match(backups[0], /^pre-migration-.*\.sqlite$/)
  const copy = new DatabaseSync(path.join(directory, 'backups', backups[0]), {
    readOnly: true,
  })
  // The copy holds the data and the schema as they were before the upgrade.
  assert.deepEqual(
    copy
      .prepare('SELECT id, parent_id FROM children')
      .all()
      .map((row) => ({ ...row })),
    [{ id: 'c1', parent_id: 'p1' }],
  )
  assert.equal(
    copy
      .prepare(
        "SELECT COUNT(*) AS count FROM sqlite_schema WHERE name = 'children_by_parent'",
      )
      .get()?.count,
    0,
  )
  copy.close()

  // Opening again with nothing pending does not take another copy.
  getDatabase({ databasePath, schemas: [schemaV2] })
  closeDatabase({ databasePath })
  assert.equal(readdirSync(path.join(directory, 'backups')).length, 1)
})

test('a checksum mismatch names the owner and version and changes nothing', () => {
  const directory = temporaryDirectory()
  const databasePath = path.join(directory, databaseFileName)
  getDatabase({ databasePath, schemas: [schemaV2] })
  closeDatabase({ databasePath })
  const edited: DatabaseSchema = {
    ...schemaV2,
    migrations: [
      schemaV2.migrations[0],
      { ...schemaV2.migrations[1], sql: 'CREATE INDEX children_by_id ON children(id)' },
    ],
  }
  assert.throws(
    () => getDatabase({ databasePath, schemas: [edited] }),
    (error: unknown) =>
      isReason('migration_checksum_mismatch')(error) &&
      (error as Error).message.includes('v2') &&
      (error as Error).message.includes('isolation-fixture') &&
      JSON.stringify((error as DatabaseError).details).includes('"versions":[2]'),
  )
  assert.equal(existsSync(path.join(directory, 'backups')), false)
})

test('the full handoff schema survives backup and restore into an isolated copy', async () => {
  const directory = temporaryDirectory()
  const databasePath = path.join(directory, databaseFileName)
  const database = getDatabase({ databasePath }).database
  const version = database
    .prepare(
      "SELECT MAX(version) AS version FROM agent_center_migrations WHERE owner = 'handoffs'",
    )
    .get() as { version: number }
  const { backup } = await backupDatabase({ database })
  closeDatabase({ databasePath })

  // Restore only into a new, isolated location; never over a live database.
  const restoredPath = path.join(directory, 'restored', databaseFileName)
  mkdirSync(path.dirname(restoredPath), { recursive: true })
  copyFileSync(backup.path, restoredPath)
  const restored = getDatabase({ databasePath: restoredPath }).database
  assert.equal(
    (
      restored
        .prepare(
          "SELECT MAX(version) AS version FROM agent_center_migrations WHERE owner = 'handoffs'",
        )
        .get() as { version: number }
    ).version,
    version.version,
  )
  assert.equal(
    (restored.prepare('PRAGMA integrity_check').get() as { integrity_check: string })
      .integrity_check,
    'ok',
  )
  assert.deepEqual(restored.prepare('PRAGMA foreign_key_check').all(), [])
  closeDatabase({ databasePath: restoredPath })
})

test('a CommonJS bundle of the guard still finds the checkout it runs from', async () => {
  // The desktop bundles its notification worker as CommonJS, where
  // import.meta.url is empty. Without its own location the development
  // guard would fall back to AGENT_CENTER_HOME, and a worker started without
  // it would apply a checkout's pending migrations to the primary database.
  const { build } = await import('esbuild')
  const directory = path.join(
    repository,
    'node_modules',
    '.cache',
    `ac-isolation-cjs-${process.pid}`,
  )
  test.after(() => rmSync(directory, { recursive: true, force: true }))
  const bundle = path.join(directory, 'isolation.cjs')
  await build({
    entryPoints: [
      path.join(repository, 'src/core/database/databaseIsolation/databaseIsolation.ts'),
    ],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
    outfile: bundle,
  })
  const { AGENT_CENTER_HOME: _home, ...env } = process.env
  const { stdout } = await execFileAsync(
    process.execPath,
    [
      '-e',
      `const m = require(${JSON.stringify(bundle)}); process.stdout.write(JSON.stringify({ ...m.resolveCodeHome({ env: {} }), ...m.isDevelopmentCheckout({ env: {} }) }))`,
    ],
    { env },
  )
  const result = JSON.parse(stdout) as { codeHome?: string; development: boolean }
  assert.equal(result.codeHome, repository)
  assert.equal(result.development, existsSync(path.join(repository, '.git')))
})
