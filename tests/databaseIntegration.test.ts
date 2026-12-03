import assert from 'node:assert/strict'
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { resolveDatabasePath } from '../src/core/database/resolveDatabasePath/resolveDatabasePath'

/**
 * A project server and the CLI are separate processes that reach the database
 * only through the shared core. The server runs the way the desktop starts it:
 * Vite under Electron's Node (ELECTRON_RUN_AS_NODE=1), or under Node when the
 * Electron binary is missing. All schemas here are temporary test schemas.
 */
const root = path.resolve(import.meta.dirname, '..')
const electron = path.join(root, 'node_modules/.bin/electron')
const serverRuntime = existsSync(electron) ? electron : process.execPath
// Resolved here so child processes can run from directories without node_modules.
const tsxLoader = import.meta.resolve('tsx')
const connection = path.join(
  root,
  'src/core/database/databaseConnection/databaseConnection.ts',
)

const probeSchema = {
  owner: 'verification-probe',
  description: 'Temporary schema for integration tests',
  migrations: [
    {
      version: 1,
      name: 'create probe',
      sql: 'CREATE TABLE verification_probe (id INTEGER PRIMARY KEY, writer TEXT NOT NULL)',
    },
  ],
}

function temporaryDirectory(props: { prefix: string }): string {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), props.prefix)))
  test.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

function temporaryProject(): string {
  const project = temporaryDirectory({ prefix: 'agent-center-db-project-' })
  execFileSync('git', ['init', '-q'], { cwd: project })
  writeFileSync(path.join(project, 'README.md'), '# probe\n')
  return project
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() =>
        typeof address === 'object' && address
          ? resolve(address.port)
          : reject(new Error('no port')),
      )
    })
  })
}

type Server = { process: ChildProcess; url: string; output: () => string }

async function startServer(props: {
  project: string
  env: NodeJS.ProcessEnv
}): Promise<Server> {
  const port = await freePort()
  const child = spawn(
    serverRuntime,
    [
      path.join(root, 'node_modules/vite/bin/vite.js'),
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    {
      cwd: root,
      detached: true,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        AC_ROOT: props.project,
        AGENT_CENTER_DESKTOP: '1',
        ...props.env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  let output = ''
  child.stdout?.on('data', (chunk) => (output += chunk))
  child.stderr?.on('data', (chunk) => (output += chunk))
  const url = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`server exited early:\n${output}`)
    const healthy = await fetch(`${url}/api/health`).then(
      (response) => response.ok,
      () => false,
    )
    if (healthy) return { process: child, url, output: () => output }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  child.kill('SIGKILL')
  throw new Error(`server did not start:\n${output}`)
}

/** Stops a server the way the desktop does: shutdown request, then SIGTERM to its group. */
async function stopServer(props: { server: Server }): Promise<void> {
  await fetch(`${props.server.url}/api/desktop/shutdown`, { method: 'POST' }).catch(
    () => undefined,
  )
  const exited = new Promise<void>((resolve) =>
    props.server.process.once('exit', () => resolve()),
  )
  if (props.server.process.exitCode === null)
    process.kill(-props.server.process.pid!, 'SIGTERM')
  await exited
}

async function databaseHealth(props: { server: Server }): Promise<Record<string, any>> {
  const response = await fetch(`${props.server.url}/api/database/health`)
  assert.equal(response.status, 200, props.server.output())
  return (await response.json()) as Record<string, any>
}

/** Runs a CLI-side script in its own Node process with the shared core. */
function runCli(props: {
  body: string
  env: NodeJS.ProcessEnv
}): Promise<{ code: number | null; output: string }> {
  const directory = temporaryDirectory({ prefix: 'agent-center-db-cli-' })
  const script = path.join(directory, 'cli.ts')
  writeFileSync(
    script,
    `import { getDatabase } from ${JSON.stringify(connection)}
const probeSchema = ${JSON.stringify(probeSchema)}
${props.body}
`,
  )
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--import', tsxLoader, script], {
      cwd: root,
      env: { ...process.env, ...props.env },
    })
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('close', (code) => resolve({ code, output }))
  })
}

/** The script's JSON line; Node may print warnings around it. */
function jsonLine(props: { output: string; start: string }): any {
  const line = props.output
    .split('\n')
    .find((candidate) => candidate.startsWith(props.start))
  assert.ok(line, props.output)
  return JSON.parse(line)
}

function runAc(props: {
  args: string[]
  cwd: string
  env: NodeJS.ProcessEnv
}): Record<string, any> {
  const stdout = execFileSync(
    process.execPath,
    [
      '--import',
      tsxLoader,
      path.join(root, 'src/cli/ac.ts'),
      'database',
      ...props.args,
      '--json',
    ],
    { cwd: props.cwd, env: { ...process.env, ...props.env }, encoding: 'utf8' },
  )
  return JSON.parse(stdout.slice(stdout.indexOf('{')))
}

test(
  'the server and the CLI share one database and close it cleanly',
  { timeout: 180_000 },
  async () => {
    const userData = temporaryDirectory({ prefix: 'agent-center-db-profile-' })
    const project = temporaryProject()
    // Clear the test runner's explicit path so both sides resolve it from the profile.
    const env = { AGENT_CENTER_USER_DATA: userData, AGENT_CENTER_DATABASE_PATH: '' }
    const databasePath = path.join(userData, 'agent-center.sqlite')

    // The CLI initializes the database on its own, without a server, and writes through a temporary schema.
    const cli = await runCli({
      env,
      body: `const database = getDatabase({ schemas: [probeSchema] }).database
database.prepare('INSERT INTO verification_probe (writer) VALUES (?)').run('cli')
console.log(JSON.stringify({ pid: process.pid, path: database.location() }))`,
    })
    assert.equal(cli.code, 0, cli.output)
    assert.equal(jsonLine({ output: cli.output, start: '{' }).path, databasePath)
    assert.equal(runAc({ args: ['status'], cwd: project, env }).path, databasePath)

    const server = await startServer({ project, env })
    try {
      const health = await databaseHealth({ server })
      assert.equal(health.path, databasePath, 'server and CLI resolve the same file')
      assert.notEqual(health.pid, process.pid)
      assert.equal(health.status, 'healthy')
      assert.equal(health.fts5, true)
      if (serverRuntime === electron)
        assert.ok(health.runtime.electron, 'the server ran on Electron')
      // The server sees the CLI's temporary schema; it does not own it, so it reports it as unregistered.
      assert.deepEqual(
        health.migrations.find(
          (migration: { owner: string }) => migration.owner === 'verification-probe',
        ),
        {
          owner: 'verification-probe',
          appliedVersion: 1,
          latestVersion: 0,
          pending: 0,
          state: 'unregistered',
        },
      )
      assert.equal(existsSync(path.join(project, 'agent-center.sqlite')), false)

      // A CLI writer holds the write lock while the server keeps answering (WAL readers are not blocked).
      const writer = runCli({
        env,
        body: `const database = getDatabase({ schemas: [probeSchema] }).database
database.exec('BEGIN IMMEDIATE')
database.prepare('INSERT INTO verification_probe (writer) VALUES (?)').run('held')
const until = Date.now() + 2500
while (Date.now() < until) {}
database.exec('COMMIT')
console.log('released')`,
      })
      await new Promise((resolve) => setTimeout(resolve, 700))
      const started = Date.now()
      const duringWrite = await databaseHealth({ server })
      assert.equal(duringWrite.status, 'healthy')
      assert.ok(Date.now() - started < 2000, 'reads are not blocked by the writer')

      // A second server starting during the write waits for the lock, then initializes.
      const second = await startServer({ project, env })
      try {
        const secondHealth = await databaseHealth({ server: second })
        assert.equal(secondHealth.path, databasePath)
        assert.notEqual(secondHealth.pid, health.pid)
      } finally {
        await stopServer({ server: second })
      }
      const writerResult = await writer
      assert.equal(writerResult.code, 0, writerResult.output)
    } finally {
      await stopServer({ server })
    }

    // Every process closed its connection: SQLite checkpointed and removed the WAL.
    assert.equal(
      existsSync(`${databasePath}-wal`),
      false,
      'all connections were closed cleanly',
    )
    const status = runAc({ args: ['check'], cwd: project, env })
    assert.equal(status.status, 'healthy')
    const rows = await runCli({
      env,
      body: `const database = getDatabase({ schemas: [probeSchema] }).database
console.log(JSON.stringify(database.prepare('SELECT writer FROM verification_probe ORDER BY id').all().map((row) => row.writer)))`,
    })
    assert.deepEqual(jsonLine({ output: rows.output, start: '[' }), ['cli', 'held'])
  },
)

test(
  'profiles, tests and the default installation resolve different databases',
  { timeout: 120_000 },
  async () => {
    const first = temporaryDirectory({ prefix: 'agent-center-db-profile-a-' })
    const second = temporaryDirectory({ prefix: 'agent-center-db-profile-b-' })
    const project = temporaryProject()
    const installation = resolveDatabasePath({ env: {} }).databasePath
    const testRun = resolveDatabasePath({}).databasePath
    const a = runAc({
      args: ['status'],
      cwd: project,
      env: { AGENT_CENTER_USER_DATA: first, AGENT_CENTER_DATABASE_PATH: '' },
    })
    const b = runAc({
      args: ['status'],
      cwd: project,
      env: { AGENT_CENTER_USER_DATA: second, AGENT_CENTER_DATABASE_PATH: '' },
    })
    const paths = [installation, testRun, a.path, b.path]
    assert.equal(new Set(paths).size, paths.length, paths.join('\n'))
    assert.equal(a.path, path.join(first, 'agent-center.sqlite'))

    // A server in an isolated profile uses that profile's database, not the installation's.
    const server = await startServer({
      project,
      env: { AGENT_CENTER_USER_DATA: second, AGENT_CENTER_DATABASE_PATH: '' },
    })
    try {
      assert.equal((await databaseHealth({ server })).path, b.path)
    } finally {
      await stopServer({ server })
    }

    // A database configured inside the project is refused and nothing is written there.
    const inside = path.join(project, 'agent-center.sqlite')
    assert.throws(() =>
      runAc({
        args: ['migrate'],
        cwd: project,
        env: { AGENT_CENTER_DATABASE_PATH: inside },
      }),
    )
    assert.equal(existsSync(inside), false)
  },
)
