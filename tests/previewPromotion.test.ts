import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { runGitOrThrow } from '../src/core/git/runGit/runGit'
import {
  promotionCandidates,
  preparePromotion,
} from '../src/core/git/previewPromotion/previewPromotion'
import { updateHostSnapshot, readHostState } from '../desktop/hostSnapshot/hostSnapshot'
import { titleBarUpdate } from '../src/components/HostUpdateButton/HostUpdateButton'

async function fixture(t: TestContext) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ac-promotion-')))
  t.after(() => rm(base, { recursive: true, force: true }))
  const repo = join(base, 'repo')
  const userData = join(base, 'data')
  await mkdir(repo)
  const git = (...args: string[]) => runGitOrThrow({ root: repo, args, isolateEnv: true })
  await git('init', '-b', 'main')
  await git('config', 'user.name', 'Test')
  await git('config', 'user.email', 'test@example.com')
  await writeFile(join(repo, 'app.ts'), 'base\n')
  await git('add', 'app.ts')
  await git('commit', '-m', 'base')
  const main = await git('rev-parse', 'HEAD')
  const agent = async (id: string, file: string) => {
    const path = join(repo, '.agent-center/worktrees', id)
    const branch = 'ac/' + id
    await git('worktree', 'add', '-b', branch, path)
    await writeFile(join(path, file), id + '\n')
    await git('-C', path, 'add', file)
    await git('-C', path, 'commit', '-m', 'Edit ' + file)
    return { path, branch, head: await git('rev-parse', branch) }
  }
  const snapshot = { repo, userData, install: async () => {}, prepare: async () => {} }
  return { repo, git, main, agent, snapshot }
}
test('Preview offers pending work on any project even when main is already promoted', async (t) => {
  const { repo, agent, main } = await fixture(t)
  await agent('conversations/a', 'app.ts')
  const { candidates } = await promotionCandidates({ repo, main })
  assert.equal(candidates.length, 1)
  assert.deepEqual(candidates[0].files, ['app.ts'])
  for (const isHostProject of [true, false]) {
    const button = titleBarUpdate({
      available: true,
      build: 'dev',
      repo,
      isHostProject,
      runningFromSnapshot: false,
      latestCommit: main,
      current: { commit: main, createdAt: '', path: '' },
      previous: null,
      behind: 0,
      updateAvailable: false,
      promotion: { main, candidates },
    })
    assert.ok(button.visible && button.canUpdate)
    assert.equal(button.label, 'Promote (1)')
  }
})
test('only reviewed work reaches main and the snapshot after a successful build', async (t) => {
  const { repo, agent, main, snapshot, git } = await fixture(t)
  const a = await agent('conversations/a', 'app.ts')
  const b = await agent('conversations/b', 'second.ts')
  await agent('conversations/c', 'excluded.ts')
  await writeFile(join(repo, 'scratch.txt'), 'keep')
  const promotion = { main, selected: [a, b] }
  const result = await updateHostSnapshot({
    ...snapshot,
    promotion,
    prepare: async ({ path }) => {
      assert.equal(await git('rev-parse', 'HEAD'), main)
      assert.equal(await readFile(join(path, 'app.ts'), 'utf8'), 'conversations/a\n')
      assert.equal(await readFile(join(path, 'second.ts'), 'utf8'), 'conversations/b\n')
      await assert.rejects(readFile(join(path, 'excluded.ts')))
    },
  })
  assert.equal(await git('rev-parse', 'main'), result.current?.commit)
  assert.equal(await readFile(join(repo, 'scratch.txt'), 'utf8'), 'keep')
  assert.deepEqual(
    (await promotionCandidates({ repo, main: result.current!.commit })).candidates.map(
      (item) => item.branch,
    ),
    ['ac/conversations/c'],
  )
})
test('conflict or failed build leaves main and snapshot unchanged', async (t) => {
  const { repo, agent, main, snapshot, git } = await fixture(t)
  const a = await agent('conversations/a', 'app.ts')
  const b = await agent('conversations/b', 'app.ts')
  await assert.rejects(
    preparePromotion({ repo, request: { main, selected: [a, b] } }),
    /Cannot merge/,
  )
  await assert.rejects(
    updateHostSnapshot({
      ...snapshot,
      promotion: { main, selected: [a] },
      prepare: async () => {
        throw new Error('bad build')
      },
    }),
    /bad build/,
  )
  assert.equal(await git('rev-parse', 'main'), main)
  assert.equal((await readHostState(snapshot)).current, null)
  assert.equal(await readFile(join(repo, 'app.ts'), 'utf8'), 'base\n')
})
test('rejects stale, dirty, feature and unregistered selections', async (t) => {
  const { repo, agent, main, git } = await fixture(t)
  const a = await agent('conversations/a', 'app.ts')
  const feature = await agent('example/feature', 'feature.ts')
  const plan = await preparePromotion({ repo, request: { main, selected: [a] } })
  await writeFile(join(a.path, 'app.ts'), 'later')
  await assert.rejects(plan.apply, /no longer ready/)
  await git('-C', a.path, 'commit', '-am', 'later')
  for (const item of [a, feature, { branch: 'main', head: main }]) {
    await assert.rejects(
      preparePromotion({ repo, request: { main, selected: [item] } }),
      /no longer ready/,
    )
  }
  await git('commit', '--allow-empty', '-m', 'move main')
  await assert.rejects(
    preparePromotion({ repo, request: { main, selected: [] } }),
    /main changed/,
  )
})
