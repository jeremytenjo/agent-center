import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const script = path.join(root, 'src/cli/ac.ts')
const electron = path.join(
  root,
  'node_modules/.bin',
  process.platform === 'win32' ? 'electron.cmd' : 'electron',
)

function runScript(props: {
  executable: string
  args: string[]
  env: NodeJS.ProcessEnv
}): {
  status: number | null
  json: Record<string, unknown>
} {
  const result = spawnSync(
    props.executable,
    ['--import', 'tsx', script, 'database', ...props.args, '--json'],
    {
      cwd: root,
      env: { ...process.env, ...props.env },
      encoding: 'utf8',
    },
  )
  const start = result.stdout.indexOf('{')
  assert.ok(start >= 0, `no JSON output: ${result.stdout}${result.stderr}`)
  return { status: result.status, json: JSON.parse(result.stdout.slice(start)) }
}

/** Project servers run as Electron child processes with ELECTRON_RUN_AS_NODE=1; the CLI runs on Node. */
const runtimes = [
  { name: 'CLI Node', executable: process.execPath, env: {} },
  ...(existsSync(electron)
    ? [
        {
          name: "Electron's Node",
          executable: electron,
          env: { ELECTRON_RUN_AS_NODE: '1' },
        },
      ]
    : []),
]

runtimes.forEach((runtime) => {
  test(`database scripts work under ${runtime.name}`, () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'agent-center-runtime-'))
    try {
      const env = {
        ...runtime.env,
        AGENT_CENTER_USER_DATA: directory,
        AGENT_CENTER_DATABASE_PATH: '',
      }
      const missing = runScript({ executable: runtime.executable, args: ['status'], env })
      assert.equal(missing.json.status, 'missing')
      const migrated = runScript({
        executable: runtime.executable,
        args: ['migrate'],
        env,
      })
      assert.equal(migrated.status, 0)
      assert.equal(migrated.json.path, path.join(directory, 'agent-center.sqlite'))
      const status = runScript({ executable: runtime.executable, args: ['check'], env })
      assert.equal(status.status, 0)
      assert.equal(status.json.status, 'healthy')
      assert.equal(status.json.fts5, true)
      const versions = status.json.runtime as { electron: string | null }
      assert.equal(versions.electron !== null, runtime.executable === electron)
      const backup = runScript({ executable: runtime.executable, args: ['backup'], env })
      assert.equal(backup.status, 0)
      assert.equal((backup.json.integrity as { ok: boolean }).ok, true)
      assert.ok(existsSync(String(backup.json.path)))
      const invalid = runScript({ executable: runtime.executable, args: ['nope'], env })
      assert.equal(invalid.status, 2)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
