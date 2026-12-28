import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import {
  connectClaudeProvider,
  setCommitMessageModel,
  setCommitMessageEffort,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import {
  generatePromotionMessage,
  generateSourceControlMessage,
} from '../src/core/sourceControl/generateCommitMessage'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { runGitOrThrow } from '../src/core/git/runGit/runGit'
import {
  promotionDiff,
  promotionCandidates,
  preparePromotion,
} from '../src/core/git/previewPromotion/previewPromotion'
import { updateHostSnapshot } from '../desktop/hostSnapshot/hostSnapshot'
import { readHostState } from '../desktop/hostSnapshot/hostState/hostState'
import { titleBarUpdate } from '../src/utils/host/titleBarUpdate/titleBarUpdate'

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
    const path = join(projectDataDirectory({ root: repo }), 'worktrees', id)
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

test('reviewed conversation edits are committed only after a successful build', async (t) => {
  const { repo, git, main, snapshot, agent } = await fixture(t)
  const a = await agent('conversations/a', 'app.ts')
  await mkdir(join(a.path, 'src'))
  const file = join(a.path, 'src/new.ts')
  await writeFile(file, 'draft')
  await git('-C', a.path, 'add', 'src/new.ts')
  await git('-C', a.path, 'commit', '-m', 'base file')
  a.head = await git('rev-parse', a.branch)
  await writeFile(file, 'reviewed')
  await writeFile(join(a.path, 'src/AccountSelector.tsx'), 'new')
  const { candidates } = await promotionCandidates({ repo, main })
  const promotion = {
    main,
    selected: [{ ...candidates[0], message: 'Add Account Selector' }],
  }
  assert.ok(candidates[0].draft)
  assert.equal(candidates[0].blocked, undefined)
  assert.equal(await git('-C', a.path, 'diff', '--cached', '--name-only'), '')
  await assert.rejects(
    updateHostSnapshot({
      ...snapshot,
      promotion,
      prepare: async () => {
        throw Error('build failed')
      },
    }),
    /build failed/,
  )
  assert.equal(await git('rev-parse', a.branch), a.head)
  const result = await updateHostSnapshot({
    ...snapshot,
    promotion,
    prepare: async ({ path }) => {
      assert.equal(await readFile(join(path, 'src/new.ts'), 'utf8'), 'reviewed')
      assert.equal(await git('rev-parse', a.branch), a.head)
    },
  })
  assert.equal(await git('show', a.branch + ':src/new.ts'), 'reviewed')
  assert.equal(await git('log', '-1', '--format=%s', a.branch), 'Add Account Selector')
  assert.equal(await git('-C', a.path, 'status', '--porcelain'), '')
  assert.deepEqual(
    (await promotionCandidates({ repo, main: result.current!.commit })).candidates,
    [],
  )
})

test('rechecks uncommitted file contents before the build and before publishing', async (t) => {
  const { repo, git, main, agent } = await fixture(t)
  const a = await agent('conversations/a', 'app.ts')
  await mkdir(join(a.path, 'src'))
  const file = join(a.path, 'src/new.ts')
  await writeFile(file, 'first')
  const { candidates } = await promotionCandidates({ repo, main })
  const request = { main, selected: [{ ...candidates[0], message: 'Add new file' }] }
  const plan = await preparePromotion({ repo, request })
  await writeFile(file, 'later')
  await assert.rejects(preparePromotion({ repo, request }), /no longer ready/)
  await assert.rejects(plan.apply, /no longer ready/)
  assert.equal(await git('rev-parse', a.branch), a.head)
  assert.equal(await git('rev-parse', 'main'), main)
  await git('-C', a.path, 'add', 'src/new.ts')
  assert.match(
    (await promotionCandidates({ repo, main })).candidates[0].blocked!,
    /staged/,
  )
})

test('a reviewed message is required and used in branch and main history', async (t) => {
  const { repo, agent, main, git, snapshot } = await fixture(t)
  const a = await agent('conversations/a', 'app.ts')
  await mkdir(join(a.path, 'src'))
  await writeFile(join(a.path, 'src/ContentStudioSettings.tsx'), 'settings')
  await writeFile(join(a.path, 'src/SocialAccountsSettings.tsx'), 'accounts')
  const {
    candidates: [draft],
  } = await promotionCandidates({ repo, main })

  for (const message of [undefined, '  ', 'one\ntwo', 'x'.repeat(201)]) {
    await assert.rejects(
      preparePromotion({ repo, request: { main, selected: [{ ...draft, message }] } }),
    )
  }
  const message = 'Manage social accounts in Content Studio settings'
  await updateHostSnapshot({
    ...snapshot,
    promotion: { main, selected: [{ ...draft, message: '  ' + message + '  ' }] },
  })
  assert.equal(await git('log', '-1', '--format=%s', a.branch), message)
  assert.equal(await git('log', '-1', '--format=%s', 'main'), 'Merge: ' + message)
})

test('promotion prompts only include reviewed uncommitted files', async (t) => {
  const { repo, main, agent } = await fixture(t)
  const a = await agent('conversations/a', 'app.ts')
  await mkdir(join(a.path, 'src'))
  const file = join(a.path, 'src/new.ts')
  await writeFile(file, 'new content')
  const {
    candidates: [{ branch, head, draft }],
  } = await promotionCandidates({ repo, main })
  const request = { branch, head, draft }
  const result = await promotionDiff({ repo, request })
  assert.deepEqual(result.files, ['src/new.ts'])
  assert.match(result.diff, /\+new content/)
  assert.doesNotMatch(result.diff, /app.ts/)
  await assert.rejects(promotionDiff({ repo, request: { ...request, root: a.path } }))
  await writeFile(file, 'changed')
  await assert.rejects(promotionDiff({ repo, request }), /changed/)
})

test('Preview and Source Control use the same configured commit model and effort', async (t) => {
  const { repo, agent, main } = await fixture(t)
  const a = await agent('conversations/a', 'app.ts')
  await mkdir(join(repo, 'src/cli'), { recursive: true })
  await writeFile(join(repo, 'src/cli/ac.ts'), '')
  await writeFile(join(repo, 'package.json'), JSON.stringify({ name: 'agent-center' }))
  await mkdir(join(a.path, 'src'))
  await writeFile(join(a.path, 'src/new.ts'), 'draft content')
  const command = join(repo, 'fake-claude')
  await writeFile(
    command,
    `#!/usr/bin/env node
const args=process.argv.slice(2)
if(args[0]==='auth') console.log(JSON.stringify({loggedIn:true,email:'test@example.com'}))
else {
 const input=require('node:fs').readFileSync(0,'utf8')
 const valid=args[args.indexOf('--model')+1]==='claude-haiku-5-5' && args[args.indexOf('--effort')+1]==='low' && input.includes('src/new.ts')
 console.log(JSON.stringify({result:valid?'feat: add draft':'wrong prompt or settings'}))
}
`,
    { mode: 0o755 },
  )
  for (const [key, value] of Object.entries({
    AC_CLAUDE_COMMAND: command,
    AGENT_CENTER_CLAUDE_ACCOUNTS: join(repo, 'accounts'),
  })) {
    const previous = process.env[key]
    process.env[key] = value
    t.after(() => {
      if (previous === undefined) delete process.env[key]
      else process.env[key] = previous
    })
  }
  await connectClaudeProvider({ root: repo, account: 'project' })
  await setCommitMessageModel({ root: repo, id: 'claude-haiku-5-5' })
  await setCommitMessageEffort({ root: repo, effort: 'low' })
  const {
    candidates: [{ branch, head, draft }],
  } = await promotionCandidates({ repo, main })
  const preview = await generatePromotionMessage({
    hostHome: repo,
    request: { branch, head, draft },
  })
  const source = await generateSourceControlMessage({ root: a.path, settingsRoot: repo })
  assert.equal(preview.message, 'feat: add draft')
  assert.deepEqual(source, preview)
})
