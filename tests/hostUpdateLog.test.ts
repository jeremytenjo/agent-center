import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  readUpdateLog,
  readUpdateHistory,
  runLogged,
  startUpdateLog,
} from '../desktop/hostUpdateLog/hostUpdateLog'
import { updateHostSnapshot } from '../desktop/hostSnapshot/hostSnapshot'
import {
  summaryHeading,
  updateLogPanel,
} from '../src/modules/hostUpdate/ui/HostUpdateLogSidebar/HostUpdateLogSidebar'
import type { HostView } from '../src/utils/host/desktopBridgeTypes/desktopBridgeTypes'

const temp = async () => realpath(await mkdtemp(join(tmpdir(), 'ac-update-log-')))

test('an update log keeps clean lines and its result, and a new run starts it over', async () => {
  const userData = await temp()
  try {
    assert.equal(await readUpdateLog({ userData }), null)
    const mirrored: string[] = []
    const first = startUpdateLog({ userData, mirror: (line) => mirrored.push(line) })
    first.log('\u001b[32mbuilt\u001b[39m in 2s   ')
    first.log('   ')
    first.finish({ ok: false, message: 'npm ci failed' })
    const failed = await readUpdateLog({ userData })
    assert.equal(failed?.ok, false)
    assert.equal(failed?.message, 'npm ci failed')
    assert.ok(failed?.finishedAt)
    assert.deepEqual(failed?.lines, ['built in 2s', '✗ npm ci failed'])
    assert.deepEqual(mirrored, failed?.lines)

    const second = startUpdateLog({ userData })
    second.log('Checking out abc1234')
    const running = await readUpdateLog({ userData })
    assert.equal(running?.finishedAt, undefined)
    assert.deepEqual(running?.lines, ['Checking out abc1234'])
    assert.deepEqual((await readUpdateLog({ userData, maxLines: 1 }))?.lines, [
      'Checking out abc1234',
    ])
    second.finish({ ok: true })
    const { entries } = await readUpdateHistory({ userData })
    assert.deepEqual(
      entries.map((entry) => entry.ok),
      [true, false],
    )
    assert.equal(entries[1]?.message, 'npm ci failed')
  } finally {
    await rm(userData, { recursive: true, force: true })
  }
})

test('commands stream each output line and fail with their last output', async () => {
  const cwd = await temp()
  try {
    const lines: string[] = []
    await runLogged({
      command: process.execPath,
      args: ['-e', "process.stdout.write('one\\ntwo\\r'); console.error('three')"],
      cwd,
      log: (line) => lines.push(line),
    })
    assert.deepEqual([...lines].sort(), ['one', 'three', 'two'])
    await assert.rejects(
      runLogged({
        command: process.execPath,
        args: ['-e', "console.error('broken lock file'); process.exit(3)"],
        cwd,
      }),
      /exit 3\)\nbroken lock file/,
    )
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

test('a snapshot update writes its steps and result to the log', async () => {
  const base = await temp()
  const repo = join(base, 'repo')
  const userData = join(base, 'user-data')
  try {
    await mkdir(join(repo, 'node_modules'), { recursive: true })
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo })
    git('init', '-q', '-b', 'main')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')
    await writeFile(join(repo, 'package-lock.json'), '{}\n')
    await writeFile(join(repo, '.gitignore'), 'node_modules\n')
    git('add', '.')
    git('commit', '-q', '-m', 'v1')
    const terminal: string[] = []
    const state = await updateHostSnapshot({
      repo,
      userData,
      onLog: (line) => terminal.push(line),
      prepare: async (props) => props.log?.('vite build finished'),
    })
    const log = await readUpdateLog({ userData })
    const short = state.current!.commit.slice(0, 7)
    assert.equal(log?.ok, true)
    assert.match(
      log!.lines[0]!,
      new RegExp(`^Building Agent Center from main at ${short}`),
    )
    assert.ok(log!.lines.includes('vite build finished'))
    assert.equal(log!.lines.at(-1), `✓ Agent Center ${short} is ready.`)
    assert.deepEqual(terminal, log!.lines)
    // A first build lists the latest commits.
    assert.equal(log?.summary?.from, null)
    assert.deepEqual(log?.summary?.changes, [{ commit: short, subject: 'v1' }])

    // The next update lists exactly the commits it brings in, newest first.
    await writeFile(join(repo, 'a.txt'), 'a\n')
    git('add', '.')
    git('commit', '-q', '-m', 'Add the update log')
    await writeFile(join(repo, 'b.txt'), 'b\n')
    git('add', '.')
    git('commit', '-q', '-m', 'Summarize promoted changes')
    const next = await updateHostSnapshot({ repo, userData, prepare: async () => {} })
    const summary = (await readUpdateLog({ userData }))?.summary
    assert.equal(summary?.from, state.current!.commit)
    assert.equal(summary?.to, next.current!.commit)
    assert.equal(summary?.total, 2)
    assert.deepEqual(
      summary?.changes.map((change) => change.subject),
      ['Summarize promoted changes', 'Add the update log'],
    )
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

const view = (
  change: Partial<Extract<HostView, { available: true }>> = {},
): HostView => ({
  available: true,
  build: 'dev',
  repo: '/repo',
  runningFromSnapshot: false,
  isHostProject: false,
  current: null,
  previous: null,
  latestCommit: null,
  behind: 0,
  updateAvailable: false,
  ...change,
})
const running = { startedAt: 'run-2', lines: ['npm ci'] }
const finished = {
  startedAt: 'run-2',
  finishedAt: 'later',
  ok: true,
  lines: ['npm ci', '✓ ready'],
}

test('the update log sidebar is open while an update runs', () => {
  const none = { seenRun: null, dismissedRun: null }
  assert.deepEqual(updateLogPanel({ view: undefined, ...none }), { visible: false })
  assert.deepEqual(updateLogPanel({ view: view(), ...none }), { visible: false })

  const open = updateLogPanel({
    view: view({ preparing: true, updateLog: running }),
    ...none,
  })
  assert.ok(open.visible)
  assert.equal(open.title, 'Promoting Agent Center')
  assert.equal(open.status, 'running')
  assert.deepEqual(open.lines, ['npm ci'])

  // The previous run's log is not shown as this run's output.
  const starting = updateLogPanel({
    view: view({ preparing: true, updateLog: finished }),
    ...none,
  })
  assert.ok(starting.visible)
  assert.deepEqual(starting.lines, ['Starting…'])

  // Agent Center updates quietly; only Preview shows the log.
  assert.deepEqual(
    updateLogPanel({
      view: view({ build: 'everyday', preparing: true, updateLog: running }),
      ...none,
    }),
    { visible: false },
  )
  assert.deepEqual(
    updateLogPanel({
      view: view({ build: 'everyday', updateLog: finished }),
      seenRun: 'run-2',
      dismissedRun: null,
    }),
    { visible: false },
  )

  assert.deepEqual(
    updateLogPanel({
      view: view({ preparing: true, updateLog: running }),
      seenRun: null,
      dismissedRun: 'run-2',
    }),
    { visible: false },
  )
})

test('a finished update stays open only where it was watched, until closed', () => {
  const ended = view({ updateLog: finished })
  assert.deepEqual(updateLogPanel({ view: ended, seenRun: null, dismissedRun: null }), {
    visible: false,
  })
  const result = updateLogPanel({ view: ended, seenRun: 'run-2', dismissedRun: null })
  assert.ok(result.visible)
  assert.equal(result.status, 'succeeded')
  assert.match(
    result.note ?? '',
    /Agent Center shows Update; it restarts into this version when you click it/,
  )
  assert.deepEqual(
    updateLogPanel({ view: ended, seenRun: 'run-2', dismissedRun: 'run-2' }),
    { visible: false },
  )
  const failed = updateLogPanel({
    view: view({ updateLog: { ...finished, ok: false, message: 'npm ci failed' } }),
    seenRun: 'run-2',
    dismissedRun: null,
  })
  assert.ok(failed.visible)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.note, undefined)
})

test('the summary heading says how many changes are promoted', () => {
  const change = { commit: 'e4f6772', subject: 'Show a log' }
  assert.equal(
    summaryHeading({
      from: '0079fc0aaaa',
      to: 'e4f6772bbbb',
      changes: [change],
      total: 1,
    }),
    '1 change · 0079fc0 → e4f6772',
  )
  assert.equal(
    summaryHeading({
      from: '0079fc0aaaa',
      to: 'e4f6772bbbb',
      changes: [change],
      total: 42,
    }),
    '42 changes · 0079fc0 → e4f6772',
  )
  assert.equal(
    summaryHeading({ from: null, to: 'e4f6772bbbb', changes: [change], total: 1 }),
    'First build, from e4f6772',
  )
  const summary = { from: 'a', to: 'b', changes: [change], total: 1 }
  const panel = updateLogPanel({
    view: view({ preparing: true, updateLog: { ...running, summary } }),
    seenRun: null,
    dismissedRun: null,
  })
  assert.ok(panel.visible)
  assert.deepEqual(panel.summary, summary)
})
