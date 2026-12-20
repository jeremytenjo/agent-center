import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { startBuildWatch } from '../desktop/viteBuildWatch/viteBuildWatch'

const alive = (pid: number | undefined): boolean => {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function until(check: () => boolean, timeout = 5000): Promise<void> {
  const deadline = Date.now() + timeout
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

test('a build watch restarts when its config changes and leaves no process after stop', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ac-build-watch-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const config = join(directory, 'vite.config.ts')
  await writeFile(config, 'export default { a: 1 }\n')
  let restarts = 0
  const build = startBuildWatch({
    command: process.execPath,
    args: ['-e', 'setInterval(() => {}, 1000)'],
    cwd: directory,
    restartOn: config,
    interval: 20,
    onRestart: () => restarts++,
  })
  t.after(() => build.stop())
  const first = build.process()?.pid
  assert.ok(alive(first))

  // Rewriting the same content is not a change.
  await writeFile(config, 'export default { a: 1 }\n')
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(restarts, 0)
  assert.equal(build.process()?.pid, first)

  await writeFile(config, 'export default { a: 2 }\n')
  await until(() => restarts === 1)
  const second = build.process()?.pid
  assert.notEqual(second, first)
  await until(() => !alive(first))
  assert.ok(alive(second))

  build.stop()
  await until(() => !alive(second))
  await writeFile(config, 'export default { a: 3 }\n')
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(restarts, 1)
})
