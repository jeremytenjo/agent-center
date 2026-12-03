import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { runCli } from '../src/cli/runCli/runCli'
import { getDatabase } from '../src/core/database/databaseConnection/databaseConnection'
import { ingestActivity } from '../src/core/activity/activityStorage/activityStorage'
import { permanentlyDeleteActivityContext } from '../src/core/activity/activityQueue/activityQueue'
import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { resolveGitActivityRepository } from '../src/core/activity/gitActivity/gitActivityPolicy/gitActivityPolicy'
import {
  readGitActivity,
  readGitRevisionRange,
  readGitRevisionReachability,
} from '../src/core/activity/gitActivity/readGitActivity/readGitActivity'
import { stageActivity } from '../src/core/activity/activitySpool/activitySpool'
import { inspectActivityLocation } from '../src/core/activity/projectActivity/projectActivity'

function git(props: { root: string; args: string[] }) {
  return {
    output: execFileSync('git', ['-C', props.root, ...props.args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim(),
  }
}

function repositoryFixture(props: { root: string; format?: string }) {
  mkdirSync(props.root)
  git({
    root: props.root,
    args: [
      'init',
      '-b',
      'trunk',
      ...(props.format ? ['--object-format=' + props.format] : []),
    ],
  })
  git({ root: props.root, args: ['config', 'user.name', 'Test'] })
  git({ root: props.root, args: ['config', 'user.email', 'test@example.test'] })
  const run = (args: string[]) => git({ root: props.root, args }).output
  const commit = (path: string, message: string) => {
    const file = join(props.root, path)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, message)
    run(['add', '--', path])
    run(['commit', '-m', message])
    return run(['rev-parse', 'HEAD'])
  }
  return { run, commit }
}

async function command(props: { root: string; args: string[] }) {
  const result = await runCli({
    cwd: props.root,
    argv: ['activity', ...props.args, '--json'],
  })
  assert.equal(result.exitCode, 0, result.stderr || result.stdout)
  return { data: JSON.parse(result.stdout) }
}

test('Git background polling recovers operations, isolates checkouts, preserves decisions and respects revocation', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'ac-git-activity-'))
  const oldUserData = process.env.AGENT_CENTER_USER_DATA
  process.env.AGENT_CENTER_USER_DATA = join(directory, 'user-data')
  t.after(() => {
    if (oldUserData === undefined) delete process.env.AGENT_CENTER_USER_DATA
    else process.env.AGENT_CENTER_USER_DATA = oldUserData
    rmSync(directory, { recursive: true, force: true })
  })
  const root = join(directory, 'repo')
  const other = join(directory, 'other')
  const clone = join(directory, 'clone')
  const linked = join(directory, 'linked')
  const repo = repositoryFixture({ root })
  const independent = repositoryFixture({ root: other, format: 'sha256' })
  const base = repo.commit('base.ts', 'base')
  const otherOid = independent.commit('other.ts', 'independent SHA-256')
  git({ root: directory, args: ['clone', root, clone] })
  await command({ root, args: ['external', 'enable', 'git'] })
  await command({ root, args: ['external', 'authorize', 'git', '--root', root] })
  await command({ root, args: ['external', 'authorize', 'git', '--root', other] })
  const first = (await command({ root, args: ['external', 'poll'] })).data
  assert.equal(first.git.length, 2)
  assert.ok(
    first.git.every(
      (report: { result: { commits: number } }) => report.result.commits === 1,
    ),
    JSON.stringify(first),
  )
  assert.equal(
    (await resolveGitActivityRepository({ root: clone })).repository,
    undefined,
  )
  const again = (await command({ root, args: ['external', 'poll', '--scheduled'] })).data
  assert.ok(
    again.git.every(
      (report: { result: { unchanged: boolean } }) => report.result.unchanged,
    ),
  )
  const { repository: original } = await resolveGitActivityRepository({ root })
  assert.ok(original)
  const { repository: separate } = await resolveGitActivityRepository({ root: other })
  assert.ok(separate)
  assert.notEqual(original.project.projectId, separate.project.projectId)
  assert.equal(
    (await readGitActivity({ repository: separate, oid: otherOid })).commits[0]?.oid,
    otherOid,
  )
  assert.equal(
    (await readGitActivity({ repository: separate, oid: base })).commits.length,
    0,
  )

  repo.run(['branch', 'short-lived'])
  repo.run(['worktree', 'add', '-b', 'work', linked])
  await command({
    root,
    args: ['external', 'authorize', 'git', '--root', linked, '--owner', root],
  })
  const { project } = await resolveActivityProject({ root })
  const now = new Date(Date.now() - 3000).toISOString()
  const sessions = [
    {
      id: 'internal-session',
      conversationId: 'internal-chat',
      featureId: 'example',
      workspaceId: 'work',
    },
    {
      id: 'external:codex-test',
      conversationId: 'external:codex-test',
      harness: 'codex',
      nativeSessionId: 'native-codex',
      workspaceId: 'work',
    },
    {
      id: 'external:claude-test',
      conversationId: 'external:claude-test',
      harness: 'claude-code',
      nativeSessionId: 'native-claude',
      workspaceId: 'work',
    },
    {
      id: 'overlap',
      conversationId: 'overlap-chat',
      workspaceId: (await inspectActivityLocation({ root: linked })).location
        .checkoutWitness,
    },
    { id: 'unrelated', conversationId: 'unrelated', workspaceId: 'work' },
    {
      id: 'feature-session',
      agentId: 'agent-owned',
      conversationId: 'agent-owned',
      featureId: 'example',
      taskId: 'T-01',
      planVersion: 'v1',
      workspaceId: 'work',
    },
  ]
  ingestActivity({
    project,
    origin: 'historical',
    sessions: sessions.map((session) => ({ ...session, startedAt: now })),
    gitEvidence: [
      {
        kind: 'feature-agent',
        featureId: 'example',
        occurredAt: now,
        sourceRef: 'features/example/.agent-center/state.json#agent:agent-owned',
        agentId: 'agent-owned',
        workspace: 'work',
      },
      {
        kind: 'task-claimed',
        featureId: 'example',
        occurredAt: now,
        sourceRef: 'features/example/.agent-center/state.json#task:T-01',
        taskId: 'T-01',
        planVersion: 'v1',
        actor: 'agent-owned',
        session: 'claim-session',
        baseRevision: base,
      },
    ],
    events: [
      {
        version: 1,
        source: 'test-session',
        sourceId: 'changed',
        type: 'file_changes',
        occurredAt: now,
        conversationId: 'overlap-chat',
        sessionId: 'overlap',
        reference: { kind: 'workspace_file', id: 'implementation.ts' },
      },
    ],
  })
  const linkedGit = (args: string[]) => git({ root: linked, args }).output
  writeFileSync(join(linked, 'implementation.ts'), 'implementation\n')
  linkedGit(['add', 'implementation.ts'])
  linkedGit([
    'commit',
    '-m',
    'implementation\n\nAgent-Center-Session: internal-session\nAgent-Center-Session: codex:native-codex\nAgent-Center-Session: claude-code:native-claude',
  ])
  const implementation = linkedGit(['rev-parse', 'HEAD'])
  assert.equal(
    (await command({ root, args: ['git', 'reconcile'] })).data.git[0].result.commits,
    1,
  )
  const { repository } = await resolveGitActivityRepository({ root })
  assert.ok(repository)
  const associated = await readGitActivity({ repository, oid: implementation })
  assert.deepEqual(
    Object.fromEntries(associated.links.map((link) => [link.sessionId, link.confidence])),
    {
      'internal-session': 'explicit',
      'external:codex-test': 'explicit',
      'external:claude-test': 'explicit',
      overlap: 'suggested',
      'feature-session': 'strongly-inferred',
    },
  )
  assert.equal(
    associated.events.find((event) => event.checkoutId && event.kind === 'commit')?.ref,
    'HEAD',
  )
  assert.ok(associated.commits[0].paths.includes('implementation.ts'))
  await command({
    root,
    args: [
      'git',
      'reject',
      '--revision',
      implementation,
      '--session',
      'overlap',
      '--replacement-session',
      'unrelated',
    ],
  })
  await permanentlyDeleteActivityContext({ root, conversationId: 'external:claude-test' })
  repo.run(['merge', '--ff-only', 'work'])
  repo.run(['branch', '-d', 'short-lived'])
  repo.run(['tag', '-a', 'test-release', '-m', 'release'])
  const content = repo.commit('content/posts/story/media/file.bin', 'content only')
  writeFileSync(join(root, 'next.ts'), 'code\n')
  const mixed = repo.commit('posts/mixed.md', 'temporary content')
  repo.run(['add', 'next.ts'])
  repo.run(['commit', '--amend', '-m', 'mixed\n\nAgent-Center-Session: internal-session'])
  const rewritten = repo.run(['rev-parse', 'HEAD'])
  repo.run(['worktree', 'remove', linked])
  await command({ root, args: ['external', 'poll'] })
  const final = await readGitActivity({ repository })
  assert.ok(
    final.events.some(
      (event) =>
        event.kind === 'fast-forward' &&
        event.ref === 'refs/heads/trunk' &&
        event.previousOid === base &&
        event.oid === implementation,
    ),
  )
  assert.ok(
    final.events.some(
      (event) =>
        event.kind === 'branch-deleted' && event.ref === 'refs/heads/short-lived',
    ),
  )
  assert.ok(
    final.events.some(
      (event) => event.kind === 'tag-created' && event.ref === 'refs/tags/test-release',
    ),
  )
  assert.ok(final.events.some((event) => event.kind === 'worktree-removed'))
  assert.equal(
    final.featureEvidence.some((record) => record.kind === 'merge-approved'),
    false,
  )
  assert.equal(
    final.commits.find((commit) => commit.oid === content)?.classification,
    'content',
  )
  assert.equal(
    final.commits.find((commit) => commit.oid === rewritten)?.classification,
    'mixed',
  )
  assert.equal(
    final.links.some((link) => link.sessionId === 'external:claude-test'),
    false,
  )
  assert.equal(
    final.links.filter((link) => link.sessionId === 'internal-session').length,
    2,
  )
  assert.ok(
    final.links.some(
      (link) => link.sessionId === 'overlap' && link.confidence === 'rejected',
    ),
  )
  assert.ok(
    final.links.some(
      (link) => link.sessionId === 'unrelated' && link.confidence === 'user-confirmed',
    ),
  )
  assert.equal(
    (await readGitActivity({ repository, implementationOnly: true })).commits.some(
      (commit) => commit.oid === content,
    ),
    false,
  )
  assert.deepEqual(
    (await readGitRevisionReachability({ repository, oid: mixed })).refs,
    [],
  )
  assert.equal(
    (await readGitRevisionRange({ repository, from: base, to: rewritten })).complete,
    true,
  )
  const moved = join(directory, 'moved')
  renameSync(root, moved)
  const { repository: relocated } = await resolveGitActivityRepository({ root: moved })
  assert.ok(relocated)
  assert.equal(relocated.project.projectId, project.projectId)
  assert.ok(
    (await readGitActivity({ repository: relocated })).links.some(
      (link) => link.confidence === 'user-confirmed',
    ),
  )
  await command({ root: moved, args: ['external', 'revoke', 'git', '--root', moved] })
  assert.equal(
    (await resolveGitActivityRepository({ root: moved })).repository,
    undefined,
  )
  await command({ root: clone, args: ['external', 'authorize', 'git', '--root', clone] })
  const { repository: independentlyAuthorized } = await resolveGitActivityRepository({
    root: clone,
  })
  assert.ok(independentlyAuthorized)
  await assert.rejects(
    readGitActivity({
      repository: independentlyAuthorized,
      repositoryId: final.repositoryId,
    }),
    /outside this activity project/,
  )
  await command({
    root: clone,
    args: ['reassociate', project.projectId, '--root', clone],
  })
  const relocatedHistory = (
    await command({
      root: clone,
      args: [
        'git',
        'events',
        '--repository-id',
        final.repositoryId,
        '--revision',
        implementation,
      ],
    })
  ).data
  assert.equal(relocatedHistory.historicalRepository, true)
  assert.ok(
    relocatedHistory.links.some(
      (link: { confidence: string }) => link.confidence === 'user-confirmed',
    ),
  )
})

test('bounded indexing resumes and distinguishes retained rewrite, merge, rebase, cherry-pick and revert evidence', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'ac-git-history-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const root = join(directory, 'repo')
  const repo = repositoryFixture({ root })
  const base = repo.commit('base.txt', 'base')
  repo.run(['switch', '-c', 'topic'])
  const picked = repo.commit('topic.txt', 'topic implementation')
  repo.run(['switch', 'trunk'])
  repo.commit('trunk.txt', 'parallel implementation')
  repo.run(['merge', '--no-ff', '--no-edit', 'topic'])
  const merge = repo.run(['rev-parse', 'HEAD'])
  repo.run(['switch', '-c', 'pick', base])
  repo.run(['cherry-pick', picked])
  repo.run(['revert', '--no-edit', 'HEAD'])
  repo.run(['rebase', 'trunk'])
  const { project } = await resolveActivityProject({ root })
  const { location } = await inspectActivityLocation({ root })
  const repository = {
    project,
    root,
    common: join(root, '.git'),
    checkouts: [{ root, checkoutId: location.checkoutWitness! }],
    excludedRoots: new Set<string>(),
  }
  const { reconcileGitActivity } =
    await import('../src/core/activity/gitActivity/reconcileGitActivity/reconcileGitActivity')
  const first = await reconcileGitActivity({ repository, limit: 1 })
  assert.equal(first.commits, 1)
  assert.equal(first.pending, true)
  for (let index = 0; index < 12; index++) {
    const result = await reconcileGitActivity({ repository, limit: 2 })
    if (!result.pending) break
  }
  const activity = await readGitActivity({ repository })
  assert.equal(activity.coverage.pending, false)
  assert.equal(activity.commits.find((commit) => commit.oid === merge)?.parents.length, 2)
  assert.equal(activity.links.length, 0)
  for (const kind of ['merge', 'cherry-pick', 'revert', 'rebase']) {
    assert.ok(
      activity.events.some((event) => event.kind === kind),
      `${kind}: ${JSON.stringify(activity.events)}`,
    )
  }
  assert.equal((await reconcileGitActivity({ repository })).unchanged, true)
  assert.equal((await readGitActivity({ repository, oid: picked })).commits.length, 1)
})

test('retained feature evidence and durable intake preserve verified revisions and approvals', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'ac-git-evidence-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const root = join(directory, 'repo')
  const repo = repositoryFixture({ root })
  const base = repo.commit('base', 'base')
  const oid = repo.commit('evidence', 'verified implementation')
  const at = new Date().toISOString()
  const { project } = await resolveActivityProject({ root })
  const { location } = await inspectActivityLocation({ root })
  const state = join(root, 'features', 'demo', '.agent-center', 'state.json')
  mkdirSync(join(state, '..'), { recursive: true })
  writeFileSync(
    state,
    JSON.stringify({
      schemaVersion: 1,
      featureId: 'demo',
      updatedAt: at,
      archive: { archivedAt: at },
      tasks: {
        'T-01': {
          status: 'verified',
          updatedAt: at,
          verifiedAt: at,
          verifiedRevision: oid,
          planVersion: 'v1',
        },
      },
    }),
  )
  writeFileSync(
    join(root, 'features', 'demo', 'feature.ts'),
    `
    import { defineFeature } from '@agent-center/schemas/define'
    export default defineFeature({ id: 'demo', title: 'Demo', description: 'Demo',
      discovery: { problem: 'A problem', desiredOutcome: 'An outcome' } })
  `,
  )
  const preservedState = readFileSync(state, 'utf8')
  mkdirSync(join(root, '.agent-center'))
  writeFileSync(
    join(root, '.agent-center', 'merge-reviews.json'),
    JSON.stringify({
      schemaVersion: 1,
      reviews: [
        {
          id: 'review-1',
          featureId: 'demo',
          featureTitle: 'Demo',
          targetBranch: 'trunk',
          planVersion: 'v1',
          revisionKey: 'r1',
          revisions: [{ taskId: 'T-01', revision: oid }],
          agentId: 'agent-1',
          notificationId: 'n1',
          status: 'merged',
          summary: 'Reviewed',
          createdAt: at,
          updatedAt: at,
          approval: {
            approvedBy: 'Jeremy',
            approvedAt: at,
            planVersion: 'v1',
            revisionKey: 'r1',
          },
          mergedAt: at,
          mergedRevision: oid,
          mergeOperation: { previousTargetRevision: base, strategy: 'fast-forward' },
        },
      ],
    }),
  )
  ingestActivity({
    project,
    origin: 'historical',
    events: [],
    sessions: [
      {
        id: 'review-session',
        conversationId: 'review-chat',
        featureId: 'demo',
        startedAt: at,
      },
    ],
    gitEvidence: [
      {
        kind: 'evaluation',
        featureId: 'demo',
        occurredAt: at,
        sourceRef: 'features/demo/.agent-center/state.json#evaluation:run-1',
        session: 'review-session',
        oid,
      },
    ],
  })
  const { database } = getDatabase({ repositoryRoot: root })
  // Simulate an unavailable primary before intake replay begins.
  const path = process.env.AGENT_CENTER_DATABASE_PATH
  process.env.AGENT_CENTER_DATABASE_PATH = join(root, 'blocked.sqlite')
  try {
    assert.ok(
      stageActivity({
        location,
        batch: {
          events: [],
          gitEvidence: [
            {
              kind: 'task-verified',
              featureId: 'demo',
              taskId: 'T-02',
              occurredAt: at,
              sourceRef: 'features/demo/.agent-center/state.json#task:T-02',
              oid,
            },
          ],
        },
      }).staged,
    )
  } finally {
    process.env.AGENT_CENTER_DATABASE_PATH = path
  }
  const { reconcileActivity } =
    await import('../src/core/activity/reconcileActivity/reconcileActivity')
  assert.equal((await reconcileActivity({ root })).failures, 0)
  assert.equal(readFileSync(state, 'utf8'), preservedState)
  assert.equal(
    database
      .prepare(
        "SELECT COUNT(*) AS total FROM activity_git_feature_evidence WHERE kind = 'task-verified'",
      )
      .get()?.total,
    2,
  )
  const repository = {
    project,
    root,
    common: join(root, '.git'),
    checkouts: [{ root, checkoutId: location.checkoutWitness! }],
    excludedRoots: new Set<string>(),
  }
  const { reconcileGitActivity } =
    await import('../src/core/activity/gitActivity/reconcileGitActivity/reconcileGitActivity')
  const { repositoryId } = await reconcileGitActivity({ repository })
  const { correlateGitActivity } =
    await import('../src/core/activity/gitActivity/gitCorrelation/gitCorrelation')
  await correlateGitActivity({ repository, repositoryId })
  const activity = await readGitActivity({ repository, featureId: 'demo', oid })
  assert.equal(activity.commits[0]?.oid, oid)
  assert.equal(activity.links[0]?.confidence, 'observed')
  assert.deepEqual(activity.links[0]?.activities, ['review'])
  assert.ok(
    activity.featureEvidence.some(
      (record) =>
        record.kind === 'merge-approved' &&
        record.actorKind === 'human' &&
        record.actor === 'Jeremy',
    ),
  )
  assert.ok(
    activity.featureEvidence.some(
      (record) =>
        record.kind === 'merged' && record.approvalRef && record.previousOid === base,
    ),
  )
})

test('shallow history is marked incomplete and newly available ancestors can be indexed', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'ac-git-shallow-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const origin = join(directory, 'origin')
  const shallow = join(directory, 'shallow')
  const repo = repositoryFixture({ root: origin })
  const first = repo.commit('one', 'one')
  repo.commit('two', 'two')
  const head = repo.commit('three', 'three')
  git({ root: directory, args: ['clone', '--depth', '1', 'file://' + origin, shallow] })
  const { project } = await resolveActivityProject({ root: shallow })
  const { location } = await inspectActivityLocation({ root: shallow })
  const repository = {
    project,
    root: shallow,
    common: join(shallow, '.git'),
    checkouts: [{ root: shallow, checkoutId: location.checkoutWitness! }],
    excludedRoots: new Set<string>(),
  }
  const { reconcileGitActivity } =
    await import('../src/core/activity/gitActivity/reconcileGitActivity/reconcileGitActivity')
  await reconcileGitActivity({ repository })
  const initial = await readGitActivity({ repository })
  assert.deepEqual(initial.coverage.shallowBoundaries, [head])
  assert.equal(initial.commits[0]?.classification, 'unknown')
  assert.equal(
    (await readGitRevisionReachability({ repository, oid: first })).available,
    false,
  )
  git({ root: shallow, args: ['fetch', '--unshallow'] })
  await reconcileGitActivity({ repository })
  const complete = await readGitActivity({ repository, ref: 'refs/heads/trunk' })
  assert.equal(complete.commits.length, 3)
  assert.equal(complete.coverage.refHistory?.complete, true)
  assert.equal(
    complete.commits.find((commit) => commit.oid === head)?.classification,
    'implementation',
  )
})

test('missing parent objects preserve available metadata and are repaired after recovery', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'ac-git-missing-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const root = join(directory, 'repo')
  const repo = repositoryFixture({ root })
  const parent = repo.commit('one', 'base')
  const head = repo.commit('two', 'has a missing parent')
  const object = join(root, '.git', 'objects', parent.slice(0, 2), parent.slice(2))
  const saved = join(directory, 'retained-object')
  renameSync(object, saved)
  const { project } = await resolveActivityProject({ root })
  const { location } = await inspectActivityLocation({ root })
  const repository = {
    project,
    root,
    common: join(root, '.git'),
    checkouts: [{ root, checkoutId: location.checkoutWitness! }],
    excludedRoots: new Set<string>(),
  }
  const { reconcileGitActivity } =
    await import('../src/core/activity/gitActivity/reconcileGitActivity/reconcileGitActivity')
  await reconcileGitActivity({ repository })
  const partial = await readGitActivity({ repository, oid: head })
  assert.deepEqual(partial.commits[0]?.parents, [parent])
  assert.equal(partial.commits[0]?.complete, false)
  assert.ok(partial.coverage.unavailable.includes(parent))
  renameSync(saved, object)
  await reconcileGitActivity({ repository })
  const recovered = await readGitActivity({ repository, oid: head })
  assert.equal(recovered.commits[0]?.complete, true)
  assert.deepEqual(recovered.commits[0]?.paths, ['two'])
  assert.deepEqual(recovered.coverage.unavailable, [])
  assert.equal((await readGitActivity({ repository, oid: parent })).commits.length, 1)
})
