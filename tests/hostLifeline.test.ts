import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { hostGone, watchHostLifeline } from '../src/server/hostLifeline/hostLifeline'

const LIFELINE_KEY = Symbol.for('agent-center.host-lifeline')
const reset = () => delete (globalThis as Record<symbol, unknown>)[LIFELINE_KEY]

test('hostGone is true once the parent is no longer the host', () => {
  assert.equal(hostGone({ hostPid: 4242, parentPid: 4242 }), false)
  assert.equal(hostGone({ hostPid: 4242, parentPid: 1 }), true)
})

test('watchHostLifeline only watches servers the desktop started', () => {
  reset()
  assert.equal(watchHostLifeline({ env: {} }).watching, false)
  assert.equal(watchHostLifeline({ env: { AGENT_CENTER_DESKTOP: '1' } }).watching, false)
  const env: NodeJS.ProcessEnv = { AGENT_CENTER_HOST_PID: '4242' }
  assert.equal(watchHostLifeline({ env }).watching, false)
  assert.equal(env.AGENT_CENTER_HOST_PID, undefined, 'the pid is not inherited')
})

test(
  'watchHostLifeline ends the server once the host is gone',
  { skip: process.platform === 'win32' ? 'no reparenting on Windows' : false },
  async () => {
    reset()
    let parent = 4242
    let ended = 0
    watchHostLifeline({
      env: { AGENT_CENTER_DESKTOP: '1', AGENT_CENTER_HOST_PID: '4242' },
      parentPid: () => parent,
      end: () => ended++,
      intervalMs: 10,
    })
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(ended, 0)
    parent = 1
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(ended, 1)
    reset()
  },
)

test(
  'a detached server exits after the process that started it is killed',
  { skip: process.platform === 'win32' ? 'no reparenting on Windows' : false },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ac-lifeline-'))
    try {
      const lifeline = fileURLToPath(
        new URL('../src/server/hostLifeline/hostLifeline.ts', import.meta.url),
      )
      const pidFile = join(directory, 'server.pid')
      const server = join(directory, 'server.mjs')
      await writeFile(
        server,
        `import { writeFileSync } from 'node:fs'
const { watchHostLifeline } = await import(${JSON.stringify(lifeline)})
watchHostLifeline({ intervalMs: 50 })
writeFileSync(${JSON.stringify(pidFile)}, String(process.pid))
setInterval(() => undefined, 1000)
`,
      )
      // The host starts the server detached with its pid, then dies without stopping it.
      const host = join(directory, 'host.mjs')
      await writeFile(
        host,
        `import { spawn } from 'node:child_process'
spawn(process.execPath, ['--import', 'tsx', ${JSON.stringify(server)}], {
  detached: true,
  stdio: 'ignore',
  env: { ...process.env, AGENT_CENTER_DESKTOP: '1', AGENT_CENTER_HOST_PID: String(process.pid) },
}).unref()
setInterval(() => undefined, 1000)
`,
      )
      const started = spawn(process.execPath, [host], { stdio: 'ignore' })
      let serverPid = 0
      for (let attempt = 0; attempt < 100 && !serverPid; attempt++) {
        serverPid = Number(await readFile(pidFile, 'utf8').catch(() => '0'))
        if (!serverPid) await new Promise((resolve) => setTimeout(resolve, 50))
      }
      assert.ok(serverPid > 0, 'the server started')
      started.kill('SIGKILL')
      const alive = () => {
        try {
          process.kill(serverPid, 0)
          return true
        } catch {
          return false
        }
      }
      for (let attempt = 0; attempt < 100 && alive(); attempt++)
        await new Promise((resolve) => setTimeout(resolve, 50))
      const stillAlive = alive()
      if (stillAlive) process.kill(serverPid, 'SIGKILL')
      assert.equal(stillAlive, false, 'the orphaned server stopped itself')
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  },
)
