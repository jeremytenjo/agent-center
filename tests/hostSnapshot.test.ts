import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  buildDesktop,
  hostStatus,
  readHostState,
  resolveHostSnapshot,
  rollbackHostSnapshot,
  updateHostSnapshot,
} from '../desktop/hostSnapshot/hostSnapshot'

async function hostFixture() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ac-host-')))
  const repo = join(base, 'repo')
  const userData = join(base, 'user-data')
  await mkdir(repo)
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  await writeFile(join(repo, 'package-lock.json'), '{"lockfileVersion":3}\n')
  await writeFile(join(repo, '.gitignore'), 'node_modules\n')
  await writeFile(join(repo, 'app.txt'), 'v1\n')
  git('add', '.')
  git('commit', '-q', '-m', 'v1')
  await mkdir(join(repo, 'node_modules', 'dep'), { recursive: true })
  await writeFile(join(repo, 'node_modules', 'dep', 'index.js'), 'module.exports = 1\n')
  const commit = async (text: string, lock?: string) => {
    await writeFile(join(repo, 'app.txt'), `${text}\n`)
    if (lock) await writeFile(join(repo, 'package-lock.json'), lock)
    git('commit', '-qam', text)
    return git('rev-parse', 'HEAD')
  }
  return {
    repo,
    userData,
    git,
    commit,
    cleanup: () => rm(base, { recursive: true, force: true }),
  }
}

const prepared: string[] = []
const hooks = {
  prepare: async (props: { path: string }) => {
    prepared.push(props.path)
  },
  install: async () => {
    throw new Error('npm ci should not run when a lock file matches.')
  },
}

test('the host runs from a pinned snapshot that working-checkout edits do not change', async () => {
  const fixture = await hostFixture()
  try {
    assert.equal(await resolveHostSnapshot(fixture), null)
    const state = await updateHostSnapshot({ ...fixture, ...hooks })
    const snapshot = state.current!
    assert.equal(snapshot.commit, fixture.git('rev-parse', 'main'))
    assert.ok(!snapshot.path.startsWith(fixture.repo))
    assert.ok(prepared.includes(snapshot.path))
    // Dependencies were reused because the lock file matches the checkout's.
    assert.ok(existsSync(join(snapshot.path, 'node_modules', 'dep', 'index.js')))
    assert.deepEqual(await resolveHostSnapshot(fixture), snapshot)

    // Uncommitted and committed edits in the checkout leave the snapshot alone.
    await writeFile(join(fixture.repo, 'app.txt'), 'agent edit\n')
    assert.equal(await readFile(join(snapshot.path, 'app.txt'), 'utf8'), 'v1\n')
    fixture.git('checkout', '-q', '--', 'app.txt')
    await fixture.commit('v2')
    assert.equal(await readFile(join(snapshot.path, 'app.txt'), 'utf8'), 'v1\n')

    const status = await hostStatus(fixture)
    assert.equal(status.updateAvailable, true)
    assert.equal(status.behind, 1)
  } finally {
    await fixture.cleanup()
  }
})

test('updating keeps one previous snapshot and rollback restores it', async () => {
  const fixture = await hostFixture()
  try {
    const first = (await updateHostSnapshot({ ...fixture, ...hooks })).current!
    await fixture.commit('v2')
    const second = await updateHostSnapshot({ ...fixture, ...hooks })
    assert.deepEqual(second.previous, first)
    assert.equal(await readFile(join(second.current!.path, 'app.txt'), 'utf8'), 'v2\n')
    assert.equal((await hostStatus(fixture)).updateAvailable, false)

    await fixture.commit('v3')
    const third = await updateHostSnapshot({ ...fixture, ...hooks })
    assert.deepEqual(third.previous, second.current)
    // Only the previous snapshot is kept; the oldest one is removed.
    assert.equal(existsSync(first.path), false)
    assert.ok(!fixture.git('worktree', 'list').includes(first.path))

    const rolledBack = await rollbackHostSnapshot(fixture)
    assert.deepEqual(rolledBack.current, second.current)
    assert.deepEqual((await readHostState(fixture)).current, second.current)
  } finally {
    await fixture.cleanup()
  }
})

test('updating refuses while an agent runs and installs when the lock file changed', async () => {
  const fixture = await hostFixture()
  try {
    await assert.rejects(
      updateHostSnapshot({
        ...fixture,
        ...hooks,
        busy: async () => 'An agent is still running.',
      }),
      /agent is still running/,
    )
    assert.equal((await readHostState(fixture)).current, null)

    await fixture.commit('v2', '{"lockfileVersion":3,"changed":true}\n')
    // No snapshot or checkout has dependencies for this lock file.
    await rm(join(fixture.repo, 'node_modules'), { recursive: true, force: true })
    const installed: string[] = []
    const state = await updateHostSnapshot({
      ...fixture,
      prepare: hooks.prepare,
      install: async (props) => {
        installed.push(props.path)
      },
    })
    assert.deepEqual(installed, [state.current!.path])

    await assert.rejects(
      rollbackHostSnapshot(fixture),
      /no earlier Agent Center version/,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('a failed install leaves no half-made snapshot behind', async () => {
  const fixture = await hostFixture()
  try {
    await fixture.commit('v2', '{"changed":true}\n')
    await rm(join(fixture.repo, 'node_modules'), { recursive: true, force: true })
    await assert.rejects(
      updateHostSnapshot({
        ...fixture,
        prepare: hooks.prepare,
        install: async () => {
          throw new Error('npm ci failed')
        },
      }),
      /npm ci failed/,
    )
    assert.equal((await readHostState(fixture)).current, null)
    assert.equal(fixture.git('worktree', 'list').split('\n').length, 1)
  } finally {
    await fixture.cleanup()
  }
})

test('the snapshot desktop build keeps electron and esbuild external', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ac-host-build-')))
  try {
    await mkdir(join(base, 'desktop'), { recursive: true })
    await writeFile(
      join(base, 'desktop', 'main.ts'),
      "import 'electron'\nexport const build = () => import('esbuild')\n",
    )
    await writeFile(join(base, 'desktop', 'preload.ts'), "import 'electron'\n")
    await mkdir(join(base, 'desktop', 'notifications'), { recursive: true })
    await writeFile(
      join(base, 'desktop', 'notifications', 'notificationWorker.ts'),
      'export {}\n',
    )
    await buildDesktop({ path: base })
    const main = await readFile(join(base, 'desktop', '.build', 'main.cjs'), 'utf8')
    assert.match(main, /(import|require)\("esbuild"\)/)
    assert.doesNotMatch(main, /require\.resolve\("esbuild"\)/)
    assert.ok(existsSync(join(base, 'desktop', '.build', 'preload.cjs')))
    assert.ok(existsSync(join(base, 'desktop', '.build', 'notificationWorker.cjs')))
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
