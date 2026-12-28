import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createHostUpdater, runningAgentReason } from '../desktop/hostUpdater/hostUpdater'

/** A user data folder whose host state names `current` as the prepared snapshot. */
async function fixture(props: { installed?: boolean } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ac-updater-')))
  const userData = join(base, 'user-data')
  const running = join(userData, 'host', 'aaaaaaaaaaaa')
  const current = join(userData, 'host', 'bbbbbbbbbbbb')
  await mkdir(running, { recursive: true })
  await mkdir(join(current, props.installed === false ? 'src' : 'node_modules'), {
    recursive: true,
  })
  await writeFile(
    join(userData, 'host', 'host.json'),
    JSON.stringify({
      current: { commit: 'b'.repeat(40), path: current, createdAt: '' },
      previous: { commit: 'a'.repeat(40), path: running, createdAt: '' },
    }),
  )
  return {
    base,
    userData,
    running,
    cleanup: () => rm(base, { recursive: true, force: true }),
  }
}

test('a promoted snapshot waits for Update, then restarts once no agent runs', async () => {
  const setup = await fixture()
  try {
    let busy: string | null = 'An agent is still running in demo.'
    const restarts: number[] = []
    const updater = createHostUpdater({
      build: 'everyday',
      home: setup.running,
      userData: setup.userData,
      busy: () => busy,
      restart: () => restarts.push(Date.now()),
    })
    // Promoted by Agent Center Preview: nothing restarts until the person asks.
    await updater.check()
    busy = null
    await updater.check()
    assert.equal(restarts.length, 0)
    assert.deepEqual(updater.phase(), { phase: 'idle' })

    // Update only restarts into the ready snapshot; it builds nothing.
    busy = 'An agent is still running in demo.'
    await updater.update()
    assert.deepEqual(updater.phase(), {
      phase: 'waiting',
      reason: 'An agent is still running in demo.',
    })
    assert.equal(restarts.length, 0)
    busy = null
    await updater.check()
    assert.equal(restarts.length, 1)
    // It restarts once, not on every later check.
    await updater.check()
    assert.equal(restarts.length, 1)
  } finally {
    await setup.cleanup()
  }
})

test('nothing restarts for an unfinished snapshot, the running one, or Agent Center Preview', async () => {
  const unfinished = await fixture({ installed: false })
  const restarts: string[] = []
  try {
    await createHostUpdater({
      build: 'everyday',
      home: unfinished.running,
      userData: unfinished.userData,
      busy: () => null,
      restart: () => restarts.push('unfinished'),
    }).check()
  } finally {
    await unfinished.cleanup()
  }
  const ready = await fixture()
  try {
    await createHostUpdater({
      build: 'everyday',
      home: join(ready.userData, 'host', 'bbbbbbbbbbbb'),
      userData: ready.userData,
      busy: () => null,
      restart: () => restarts.push('current'),
    }).check()
    await createHostUpdater({
      build: 'dev',
      home: '/Users/me/Dev/agent-center',
      userData: ready.userData,
      busy: () => null,
      restart: () => restarts.push('dev'),
    }).check()
  } finally {
    await ready.cleanup()
  }
  assert.deepEqual(restarts, [])
})

test('a running agent journal with a live owner holds the restart', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ac-agents-')))
  try {
    const runtime = join(
      projectDataDirectory({ root: join(base, 'demo') }),
      'agent-runtime',
    )
    await mkdir(runtime, { recursive: true })
    await writeFile(
      join(runtime, 'done.json'),
      JSON.stringify({ status: 'completed', ownerPid: process.pid }),
    )
    assert.equal(runningAgentReason({ roots: [join(base, 'demo')] }), null)
    await writeFile(
      join(runtime, 'run.json'),
      JSON.stringify({ status: 'running', ownerPid: process.pid }),
    )
    assert.equal(
      runningAgentReason({ roots: [join(base, 'demo'), join(base, 'demo')] }),
      'An agent is still running in demo.',
    )
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('a stale Update request cannot build main or authorize a later restart', async (t) => {
  const setup = await fixture({ installed: false })
  t.after(setup.cleanup)
  let restarts = 0
  const updater = createHostUpdater({
    build: 'everyday',
    home: setup.running,
    userData: setup.userData,
    busy: () => null,
    restart: () => {
      restarts++
    },
  })
  await assert.rejects(updater.update(), /No promoted update is ready/)
  await mkdir(join(setup.userData, 'host', 'bbbbbbbbbbbb', 'node_modules'))
  await updater.check()
  assert.equal(restarts, 0)
  await updater.update()
  assert.equal(restarts, 1)
})
