import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  closeAllDatabases,
  closeDatabase,
  getDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'
import { DatabaseError } from '../src/core/database/databaseError/databaseError'
import {
  type DatabaseSchema,
  databaseSchemas,
  validateDatabaseSchemas,
} from '../src/core/database/databaseSchemas/databaseSchemas'
import {
  migrateDatabase,
  migrationLedgerTable,
  readMigrationStatus,
} from '../src/core/database/migrateDatabase/migrateDatabase'
import { openDatabase } from '../src/core/database/openDatabase/openDatabase'

const root = path.resolve(import.meta.dirname, '..')

function temporaryDatabase(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'agent-center-migrations-'))
  test.after(() => rmSync(directory, { recursive: true, force: true }))
  return path.join(directory, 'agent-center.sqlite')
}

const isReason = (reason: string) => (error: unknown) =>
  error instanceof DatabaseError && error.reason === reason

const notes: DatabaseSchema = {
  owner: 'sample-notes',
  description: 'Test schema',
  migrations: [
    {
      version: 1,
      name: 'create notes',
      sql: 'CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)',
    },
    { version: 2, name: 'add tags', sql: 'ALTER TABLE notes ADD COLUMN tag TEXT' },
  ],
}

const count = (props: {
  database: ReturnType<typeof getDatabase>['database']
  sql: string
}) => (props.database.prepare(props.sql).get() as { n: number }).n

test('the default registry applies the development activity migration', () => {
  const databasePath = temporaryDatabase()
  const { database } = getDatabase({ databasePath })
  assert.ok(databaseSchemas.some((schema) => schema.owner === 'development-activity'))
  assert.equal(
    count({
      database,
      sql: "SELECT count(*) AS n FROM sqlite_schema WHERE type = 'table' AND name GLOB 'activity_*'",
    }),
    14,
  )
  closeDatabase({ databasePath })
})

test('upgrades both installed activity v2 variants without rewriting their ledger', () => {
  const schema = databaseSchemas.find((item) => item.owner === 'development-activity')
  assert.ok(schema)
  const published = schema.migrations[1]!
  const legacy = schema.migrations[3]?.legacyPrerequisite
  assert.equal(
    legacy?.checksum,
    '415ca1f7bfbd1c6479ef92a4ddf07d7dfbc403860123954ad0780f7bd1a48502',
  )
  const legacyTable = published.sql
    .replace(
      /      CREATE TABLE activity_location_history [\s\S]*?      CREATE INDEX activity_location_history_git [^\n]*\n/,
      '',
    )
    .replace('        sort_at TEXT NOT NULL,\n', '')
    .replace(
      'sort_at, COALESCE(ordinal, -1), source_id',
      'occurred_at, ordinal, source_id',
    )

  ;[false, true].forEach((legacyInstall) => {
    const { database } = openDatabase({ databasePath: temporaryDatabase() })
    try {
      migrateDatabase({
        database,
        schemas: [
          {
            ...schema,
            migrations: [
              schema.migrations[0]!,
              legacyInstall ? { ...published, sql: legacyTable } : published,
            ],
          },
        ],
      })
      if (legacyInstall) {
        // The historical build's SQL is unavailable. Its installed table
        // shape is reproduced above and its recorded fingerprint comes from the ledger.
        database
          .prepare(
            `UPDATE ${migrationLedgerTable} SET checksum = ? WHERE owner = ? AND version = 2`,
          )
          .run(legacy!.checksum, schema.owner)
      }
      const ledgerBefore = database
        .prepare(`SELECT * FROM ${migrationLedgerTable} WHERE version = 2`)
        .get()
      database.exec(
        "INSERT INTO activity_projects VALUES ('project', '/existing-checkout')",
      )
      const timestamp = '2026-12-02T20:00:00.125-05:00'
      const sortAt = '2026-12-03T01:00:00.125Z'
      database
        .prepare(`INSERT INTO activity_messages
        (project_id, feature_scope, conversation_id, source, source_id, message_id, occurred_at, role, text, origin${legacyInstall ? '' : ', sort_at'})
        VALUES ('project', '', 'conversation', 'fixture', 'source-id', 'message-id', ?, 'user', 'Preserved message', 'live'${legacyInstall ? '' : ', ?'})`)
        .run(...(legacyInstall ? [timestamp] : [timestamp, sortAt]))
      const result = migrateDatabase({ database, schemas: [schema] }).migration
      assert.deepEqual(
        result.applied.map((item) => item.version),
        [3, 4, 5, 6, 7],
      )
      assert.deepEqual(
        database.prepare(`SELECT * FROM ${migrationLedgerTable} WHERE version = 2`).get(),
        ledgerBefore,
      )
      assert.deepEqual(
        {
          ...database
            .prepare('SELECT occurred_at, sort_at, text FROM activity_messages')
            .get(),
        },
        {
          occurred_at: timestamp,
          sort_at: sortAt,
          text: 'Preserved message',
        },
      )
      assert.equal(
        database.prepare('PRAGMA integrity_check').get()?.integrity_check,
        'ok',
      )
      assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), [])
      assert.deepEqual(
        migrateDatabase({ database, schemas: [schema] }).migration.applied,
        [],
      )
    } finally {
      database.close()
    }
  })
})

test('first use creates the database and applies registered migrations once', () => {
  const databasePath = temporaryDatabase()
  const database = getDatabase({ databasePath, schemas: [notes] }).database
  assert.ok(existsSync(databasePath))
  database.prepare('INSERT INTO notes (body, tag) VALUES (?, ?)').run('hello', 'x')
  assert.equal(
    count({ database, sql: `SELECT count(*) AS n FROM ${migrationLedgerTable}` }),
    2,
  )
  // Repeated initialization reuses the connection and changes nothing.
  assert.equal(getDatabase({ databasePath, schemas: [notes] }).database, database)
  assert.deepEqual(migrateDatabase({ database, schemas: [notes] }).migration.applied, [])
  assert.deepEqual(readMigrationStatus({ database, schemas: [notes] }).migrations, [
    {
      owner: 'sample-notes',
      appliedVersion: 2,
      latestVersion: 2,
      pending: 0,
      state: 'current',
    },
  ])
  closeDatabase({ databasePath })
})

test('upgrades an existing database and preserves its data', () => {
  const databasePath = temporaryDatabase()
  const database = openDatabase({ databasePath }).database
  migrateDatabase({
    database,
    schemas: [{ ...notes, migrations: notes.migrations.slice(0, 1) }],
  })
  database.prepare('INSERT INTO notes (body) VALUES (?)').run('before upgrade')
  assert.equal(
    readMigrationStatus({ database, schemas: [notes] }).migrations[0]?.state,
    'pending',
  )
  const applied = migrateDatabase({ database, schemas: [notes] }).migration.applied
  assert.deepEqual(
    applied.map((migration) => migration.version),
    [2],
  )
  assert.deepEqual(
    { ...(database.prepare('SELECT body, tag FROM notes').get() as object) },
    { body: 'before upgrade', tag: null },
  )
  database.close()
})

test('a failing migration rolls back, keeps data, and blocks later migrations', () => {
  const databasePath = temporaryDatabase()
  const database = openDatabase({ databasePath }).database
  migrateDatabase({
    database,
    schemas: [{ ...notes, migrations: notes.migrations.slice(0, 1) }],
  })
  database.prepare('INSERT INTO notes (body) VALUES (?)').run('precious')
  const broken: DatabaseSchema = {
    ...notes,
    migrations: [
      notes.migrations[0]!,
      {
        version: 2,
        name: 'half applied',
        sql: 'CREATE TABLE extra (id INTEGER); DELETE FROM notes; INSERT INTO missing_table VALUES (1)',
      },
      { version: 3, name: 'never reached', sql: 'CREATE TABLE later (id INTEGER)' },
    ],
  }
  assert.throws(
    () => migrateDatabase({ database, schemas: [broken] }),
    (error) =>
      isReason('migration_failed')(error) &&
      (error as DatabaseError).details?.owner === 'sample-notes' &&
      (error as DatabaseError).details?.version === 2 &&
      /rolled back/.test((error as DatabaseError).message),
  )
  assert.equal(database.isTransaction, false)
  assert.equal(count({ database, sql: 'SELECT count(*) AS n FROM notes' }), 1)
  const tables = database
    .prepare(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name IN ('extra', 'later')",
    )
    .all()
  assert.deepEqual(tables, [])
  assert.equal(
    count({ database, sql: `SELECT count(*) AS n FROM ${migrationLedgerTable}` }),
    1,
  )
  // Fixing the migration lets it apply on the next start.
  migrateDatabase({ database, schemas: [notes] })
  assert.equal(count({ database, sql: 'SELECT count(*) AS n FROM notes' }), 1)
  database.close()
})

test('getDatabase does not keep a connection whose migration failed', () => {
  const databasePath = temporaryDatabase()
  const broken: DatabaseSchema = {
    owner: 'broken',
    description: 'Fails',
    migrations: [{ version: 1, name: 'bad', sql: 'CREATE TABLE (' }],
  }
  assert.throws(
    () => getDatabase({ databasePath, schemas: [broken] }),
    isReason('migration_failed'),
  )
  assert.ok(existsSync(databasePath), 'the database file is kept')
  const database = getDatabase({ databasePath, schemas: [] }).database
  assert.equal(database.isOpen, true)
  closeDatabase({ databasePath })
})

test('an edited applied migration is reported without changing the database', () => {
  const databasePath = temporaryDatabase()
  const database = openDatabase({ databasePath }).database
  migrateDatabase({ database, schemas: [notes] })
  const edited: DatabaseSchema = {
    ...notes,
    migrations: [
      { ...notes.migrations[0]!, sql: 'CREATE TABLE notes (id INTEGER PRIMARY KEY)' },
      notes.migrations[1]!,
      { version: 3, name: 'next', sql: 'CREATE TABLE next_table (id INTEGER)' },
    ],
  }
  assert.throws(
    () => migrateDatabase({ database, schemas: [edited] }),
    isReason('migration_checksum_mismatch'),
  )
  assert.equal(
    database.prepare("SELECT name FROM sqlite_schema WHERE name = 'next_table'").get(),
    undefined,
  )
  database.close()
})

test('a database migrated by newer code is refused, not downgraded', () => {
  const databasePath = temporaryDatabase()
  const database = openDatabase({ databasePath }).database
  migrateDatabase({ database, schemas: [notes] })
  assert.throws(
    () =>
      migrateDatabase({
        database,
        schemas: [{ ...notes, migrations: notes.migrations.slice(0, 1) }],
      }),
    (error) =>
      isReason('newer_than_code')(error) &&
      (error as DatabaseError).details?.appliedVersion === 2,
  )
  // Owners this code does not know are reported, not removed.
  assert.deepEqual(readMigrationStatus({ database, schemas: [] }).migrations, [
    {
      owner: 'sample-notes',
      appliedVersion: 2,
      latestVersion: 0,
      pending: 0,
      state: 'unregistered',
    },
  ])
  database.close()
})

test('invalid registrations are rejected before anything runs', () => {
  const cases: DatabaseSchema[][] = [
    [{ owner: 'Bad Owner', description: '', migrations: [] }],
    [notes, notes],
    [{ ...notes, migrations: [{ ...notes.migrations[1]! }] }],
    [
      {
        ...notes,
        migrations: [
          { version: 1, name: 'tx', sql: 'BEGIN; CREATE TABLE t (x); COMMIT' },
        ],
      },
    ],
    [{ ...notes, migrations: [{ version: 1, name: ' ', sql: 'SELECT 1' }] }],
  ]
  cases.forEach((schemas) =>
    assert.throws(
      () => validateDatabaseSchemas({ schemas }),
      isReason('migration_invalid'),
    ),
  )
})

test('migrations run in a stable owner order', () => {
  const databasePath = temporaryDatabase()
  const database = openDatabase({ databasePath }).database
  const schema = (owner: string): DatabaseSchema => ({
    owner,
    description: owner,
    migrations: [
      { version: 1, name: 'create', sql: `CREATE TABLE "${owner}" (id INTEGER)` },
    ],
  })
  const applied = migrateDatabase({
    database,
    schemas: [schema('zeta'), schema('alpha')],
  }).migration.applied
  assert.deepEqual(
    applied.map((migration) => migration.owner),
    ['alpha', 'zeta'],
  )
  database.close()
})

function runChild(props: { script: string; env: NodeJS.ProcessEnv }): Promise<{
  code: number | null
  output: string
}> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', props.script], {
      cwd: root,
      env: { ...process.env, ...props.env },
    })
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('close', (code) => resolve({ code, output }))
  })
}

test('concurrent processes apply each migration exactly once', async () => {
  const databasePath = temporaryDatabase()
  const script = path.join(path.dirname(databasePath), 'migrate.ts')
  writeFileSync(
    script,
    `import { getDatabase } from ${JSON.stringify(path.join(root, 'src/core/database/databaseConnection/databaseConnection.ts'))}
const slow = Array.from({ length: 2000 }, (_, index) => \`INSERT INTO items VALUES (\${index});\`).join('\\n')
const schema = {
  owner: 'race',
  description: 'race',
  migrations: [
    { version: 1, name: 'create', sql: 'CREATE TABLE items (id INTEGER PRIMARY KEY);' + slow },
    { version: 2, name: 'second', sql: 'CREATE TABLE second (id INTEGER)' },
  ],
}
getDatabase({ databasePath: process.env.RACE_DATABASE, schemas: [schema] })
console.log('migrated')
`,
  )
  const env = { RACE_DATABASE: databasePath }
  const results = await Promise.all([
    runChild({ script, env }),
    runChild({ script, env }),
    runChild({ script, env }),
  ])
  results.forEach((result) => assert.equal(result.code, 0, result.output))
  const database = openDatabase({ databasePath }).database
  assert.deepEqual(
    database
      .prepare(
        `SELECT version FROM ${migrationLedgerTable} WHERE owner = 'race' ORDER BY version`,
      )
      .all()
      .map((row) => (row as { version: number }).version),
    [1, 2],
  )
  assert.equal(count({ database, sql: 'SELECT count(*) AS n FROM items' }), 2000)
  database.close()
})

test('closing releases the connection and the next use reopens it', () => {
  const databasePath = temporaryDatabase()
  const first = getDatabase({ databasePath, schemas: [] }).database
  assert.deepEqual(closeDatabase({ databasePath }), { closed: true })
  assert.equal(first.isOpen, false)
  assert.deepEqual(closeDatabase({ databasePath }), { closed: false })
  const second = getDatabase({ databasePath, schemas: [] }).database
  assert.notEqual(second, first)
  assert.equal(second.isOpen, true)
  assert.equal(closeAllDatabases().closed, 1)
  assert.equal(second.isOpen, false)
})

test('a process that exits normally closes the database and checkpoints its WAL', async () => {
  const databasePath = temporaryDatabase()
  const script = path.join(path.dirname(databasePath), 'exit.ts')
  writeFileSync(
    script,
    `import { getDatabase } from ${JSON.stringify(path.join(root, 'src/core/database/databaseConnection/databaseConnection.ts'))}
const database = getDatabase({ databasePath: process.env.EXIT_DATABASE, schemas: [] }).database
database.exec('CREATE TABLE kept (id INTEGER); INSERT INTO kept VALUES (1)')
process.exit(0)
`,
  )
  const result = await runChild({ script, env: { EXIT_DATABASE: databasePath } })
  assert.equal(result.code, 0, result.output)
  assert.equal(
    existsSync(`${databasePath}-wal`),
    false,
    'the WAL was checkpointed on close',
  )
  const database = openDatabase({ databasePath }).database
  assert.equal(count({ database, sql: 'SELECT count(*) AS n FROM kept' }), 1)
  database.close()
})

test('adopts the installed content-management v3 layout and preserves private data', () => {
  const catalog = databaseSchemas.find((schema) => schema.owner === 'content-management')!
  const editorial = databaseSchemas.find(
    (schema) => schema.owner === 'editorial-generation',
  )!
  const dependencySchemas = databaseSchemas.filter(
    (schema) => schema !== catalog && schema !== editorial,
  )
  const { database } = openDatabase({ databasePath: temporaryDatabase() })
  try {
    migrateDatabase({
      database,
      schemas: [
        ...dependencySchemas,
        { ...catalog, migrations: catalog.migrations.slice(0, 2) },
      ],
    })
    // Recreate the installed v3 table and object names with the original columns.
    const legacy = editorial.migrations[0]!.sql.split(
      '      INSERT INTO content_opportunity_queue',
    )[0]
      .replace(', edit_json TEXT', '')
      .replace(
        '        PRIMARY KEY (project_id, id), UNIQUE (project_id, context_key)',
        '        PRIMARY KEY (project_id, id)',
      )
    const objects = legacy
      .replace(
        /      CREATE TABLE content_generation_reviews [\s\S]*?(?=      CREATE TABLE content_draft_recovery)/,
        '',
      )
      .replace(/      CREATE TABLE content_generation_policies [\s\S]*/, '')
    database.exec(objects)
    database.exec(`
      CREATE INDEX content_opportunity_context ON content_opportunities(project_id, context_key);
      CREATE TRIGGER content_knowledge_insert AFTER INSERT ON knowledge_records BEGIN SELECT 1; END;
      CREATE TRIGGER content_knowledge_update AFTER UPDATE ON knowledge_records BEGIN SELECT 1; END;
      CREATE TRIGGER content_knowledge_delete AFTER DELETE ON knowledge_records BEGIN SELECT 1; END;
      CREATE TRIGGER content_milestone_insert AFTER INSERT ON activity_git_feature_evidence BEGIN SELECT 1; END;
      CREATE TRIGGER content_milestone_delete AFTER DELETE ON activity_git_feature_evidence BEGIN SELECT 1; END;
      CREATE TRIGGER content_source_deleted AFTER INSERT ON activity_conversation_deletions BEGIN SELECT 1; END;
      INSERT INTO activity_projects (id, repository_root) VALUES ('legacy-project', '/legacy-checkout');
      INSERT INTO content_opportunity_queue VALUES ('legacy-project', 'feature:queued');
      INSERT INTO content_opportunities VALUES
        ('legacy-project', 'legacy-story', 'feature:one', 'one', 'fingerprint', 'dismissed', 0, 'created', 'updated', '{}');
      INSERT INTO content_generation_runs VALUES
        ('legacy-project', 'legacy-run', 'job', 'draft', 1, 2, '{}', '{"body":"Legacy draft"}', '{}', NULL);
      INSERT INTO content_draft_recovery VALUES
        ('legacy-project', '/legacy-checkout', 'legacy-post', 'token', '{"body":"Private recovery"}', 2);
    `)
    const checksum = 'a77516bcfbfad2766f496e0a19f91346da7bf3b3cebf47cbf86d4207dad5c26f'
    database
      .prepare(`INSERT INTO ${migrationLedgerTable} VALUES (?, ?, ?, ?, ?)`)
      .run(
        catalog.owner,
        3,
        'private content generation operations',
        checksum,
        'installed',
      )
    const original = database
      .prepare(`SELECT * FROM ${migrationLedgerTable} WHERE owner = ? AND version = 3`)
      .get(catalog.owner)
    assert.deepEqual(
      migrateDatabase({ database }).migration.applied.map(({ owner, version }) => [
        owner,
        version,
      ]),
      [
        ['content-management', 4],
        ['editorial-generation', 1],
        ['editorial-generation', 2],
        ['editorial-generation', 3],
        ['editorial-generation', 4],
      ],
    )
    assert.deepEqual(
      database
        .prepare(`SELECT * FROM ${migrationLedgerTable} WHERE owner = ? AND version = 3`)
        .get(catalog.owner),
      original,
    )
    assert.equal(
      database.prepare('SELECT status FROM content_opportunities').get()?.status,
      'dismissed',
    )
    assert.equal(
      database.prepare('SELECT context_key FROM content_opportunity_queue').get()
        ?.context_key,
      'feature:queued',
    )
    assert.equal(
      database.prepare('SELECT result, edit_json FROM content_generation_runs').get()
        ?.result,
      '{"body":"Legacy draft"}',
    )
    assert.equal(
      database.prepare('SELECT data FROM content_draft_recovery').get()?.data,
      '{"body":"Private recovery"}',
    )
    assert.deepEqual(
      database
        .prepare("SELECT name FROM sqlite_schema WHERE name GLOB 'legacy_content_*'")
        .all(),
      [],
    )
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), [])
    assert.deepEqual(migrateDatabase({ database }).migration.applied, [])
  } finally {
    database.close()
  }
})

test('changelog removal drops its tables and archives the seeded changelog strategy', () => {
  const editorial = databaseSchemas.find(
    (schema) => schema.owner === 'editorial-generation',
  )!
  const writing = databaseSchemas.find((schema) => schema.owner === 'writing-profiles')!
  const others = databaseSchemas.filter(
    (schema) => schema !== editorial && schema !== writing,
  )
  const { database } = openDatabase({ databasePath: temporaryDatabase() })
  try {
    migrateDatabase({
      database,
      schemas: [
        ...others,
        { ...editorial, migrations: editorial.migrations.slice(0, 3) },
        { ...writing, migrations: writing.migrations.slice(0, 1) },
      ],
    })
    const table = (name: string) =>
      count({
        database,
        sql: `SELECT count(*) AS n FROM sqlite_schema WHERE type = 'table' AND name = '${name}'`,
      })
    assert.equal(table('content_changelog_jobs'), 1)
    assert.equal(table('content_generation_policies'), 1)
    assert.deepEqual(
      migrateDatabase({ database }).migration.applied.map(({ owner, version }) => [
        owner,
        version,
      ]),
      [
        ['editorial-generation', 4],
        ['writing-profiles', 2],
      ],
    )
    assert.equal(table('content_changelog_jobs'), 0)
    assert.equal(table('content_generation_policies'), 0)
    assert.equal(
      count({
        database,
        sql: "SELECT archived AS n FROM writing_strategies WHERE id = 'customer-changelog'",
      }),
      1,
    )
    assert.equal(
      count({
        database,
        sql: "SELECT count(*) AS n FROM writing_strategy_versions WHERE strategy_id = 'customer-changelog'",
      }),
      1,
    )
  } finally {
    database.close()
  }
})
