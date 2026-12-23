import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { createFeatureAgent } from '../src/core/agents/featureAgents/featureAgents'
import { mergeApprovedReview } from '../src/core/agents/mergeReview/mergeReview'
import { approveMergeReview } from '../src/core/agents/mergeReview/approveMergeReview/approveMergeReview'
import { syncMergeReviews } from '../src/core/agents/mergeReview/syncMergeReviews/syncMergeReviews'
import { listMergeReviews } from '../src/core/agents/mergeReview/mergeReviewStore/mergeReviewStore'
import {
  listNotifications,
  setNotificationsArchived,
  setNotificationsRead,
  syncAgentActivityNotifications,
} from '../src/core/agents/notifications/notifications'
import {
  mutateFeatureState,
  readFeatureState,
} from '../src/core/repositories/stateRepository/stateRepository'
import {
  featureDefinitionSchema,
  type FeatureDefinition,
} from '../src/schemas/feature.schema'
import { resolveNotificationTarget } from '../src/utils/navigation/notificationTarget/notificationTarget'

import { createTempRepository } from './helpers/fixtures'

type Fixture = Awaited<ReturnType<typeof createTempRepository>>

const reviewGoalMarker = '[merge-review:'

function git(props: { root: string; args: string[] }): string {
  return execFileSync('git', ['-C', props.root, ...props.args], {
    encoding: 'utf8',
  }).trim()
}

async function writeSecondFeature(props: {
  fixture: Fixture
  featureId: string
  title: string
}): Promise<FeatureDefinition> {
  const feature = featureDefinitionSchema.parse({
    ...props.fixture.feature,
    id: props.featureId,
    title: props.title,
  })
  const directory = join(props.fixture.root, 'features', props.featureId)
  await mkdir(directory, { recursive: true })
  await writeFile(
    join(directory, 'feature.ts'),
    `import { defineFeature } from '@agent-center/schemas/define'\n\nexport default defineFeature(${JSON.stringify(feature, null, 2)})\n`,
    'utf8',
  )
  return feature
}

async function setAgentActivity(props: {
  fixture: Fixture
  featureId: string
  agentId: string
  at: string
}): Promise<void> {
  await mutateFeatureState({
    featureId: props.featureId,
    stateFile: join(
      props.fixture.root,
      'features',
      props.featureId,
      '.agent-center',
      'state.json',
    ),
    mutate: (state) => ({
      state: {
        ...state,
        featureAgents: (state.featureAgents ?? []).map((agent) =>
          agent.id === props.agentId
            ? {
                ...agent,
                lastAgentActivityAt: props.at,
                workingSince: undefined,
                lastReadAt: undefined,
              }
            : agent,
        ),
      },
      result: true,
    }),
  })
}

async function initGit(props: { root: string }): Promise<void> {
  git({ root: props.root, args: ['init', '-b', 'main'] })
  git({ root: props.root, args: ['config', 'user.name', 'Test'] })
  git({ root: props.root, args: ['config', 'user.email', 'test@example.invalid'] })
  await writeFile(join(props.root, '.gitignore'), '/.agent-center/\n')
  git({ root: props.root, args: ['add', '.'] })
  git({ root: props.root, args: ['commit', '-m', 'base'] })
}

async function commitWork(props: {
  root: string
  content: string
  path?: string
}): Promise<string> {
  const path = props.path ?? 'src/workflow.ts'
  await mkdir(join(props.root, dirname(path)), { recursive: true })
  await writeFile(join(props.root, path), props.content)
  git({ root: props.root, args: ['add', path] })
  git({ root: props.root, args: ['commit', '-m', `update ${path}`] })
  return git({ root: props.root, args: ['rev-parse', 'HEAD'] })
}

async function markVerified(props: {
  fixture: Fixture
  revision: string
}): Promise<void> {
  await mutateFeatureState({
    featureId: props.fixture.featureId,
    stateFile: props.fixture.stateFile,
    mutate: (state) => ({
      state: {
        ...state,
        tasks: {
          ...state.tasks,
          'T-01': {
            status: 'verified',
            updatedAt: new Date().toISOString(),
            planVersion: props.fixture.planVersion,
            verifiedRevision: props.revision,
            verifiedBy: 'reviewer',
            verifiedAt: new Date().toISOString(),
            history: [],
          },
        },
      },
      result: true,
    }),
  })
}

async function setupVerifiedRepository(): Promise<{
  fixture: Fixture
  revision: string
  base: string
}> {
  const fixture = await createTempRepository()
  await initGit({ root: fixture.root })
  const base = git({ root: fixture.root, args: ['rev-parse', 'HEAD'] })
  git({ root: fixture.root, args: ['checkout', '-b', 'feature'] })
  const revision = await commitWork({ root: fixture.root, content: 'verified work' })
  await markVerified({ fixture, revision })
  return { fixture, revision, base }
}

const reviewAgents = async (props: {
  fixture: Fixture
}): Promise<{ id: string; goal?: string; messages?: { text: string }[] }[]> => {
  const { state } = await readFeatureState({
    featureId: props.fixture.featureId,
    stateFile: props.fixture.stateFile,
  })
  return (state.featureAgents ?? []).filter((agent) =>
    agent.goal?.includes(reviewGoalMarker),
  )
}

test('scoped notifications deduplicate activity and archive only inside their scope', async () => {
  const fixture = await createTempRepository()
  const otherFeatureId = 'other-feature'
  try {
    await writeSecondFeature({
      fixture,
      featureId: otherFeatureId,
      title: 'Other Feature',
    })
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Inbox agent', modelId: 'gpt-6.1-terra' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Inbox agent')
    assert.ok(agent)
    const otherCreated = await createFeatureAgent({
      root: fixture.root,
      featureId: otherFeatureId,
      input: { name: 'Other agent', modelId: 'gpt-6.1-terra' },
    })
    const otherAgent = otherCreated.agents.find(
      (candidate) => candidate.name === 'Other agent',
    )
    assert.ok(otherAgent)
    await setAgentActivity({
      fixture,
      featureId: fixture.featureId,
      agentId: agent.id,
      at: '2026-01-15T12:00:01.000Z',
    })
    await setAgentActivity({
      fixture,
      featureId: otherFeatureId,
      agentId: otherAgent.id,
      at: '2026-01-15T12:00:01.000Z',
    })

    const first = await syncAgentActivityNotifications({ root: fixture.root })
    assert.equal(first.created.length, 2)
    const second = await syncAgentActivityNotifications({ root: fixture.root })
    assert.equal(second.created.length, 0)

    const global = await listNotifications({
      root: fixture.root,
      scope: { kind: 'global' },
    })
    assert.equal(global.notifications.length, 2)
    const featureScope = await listNotifications({
      root: fixture.root,
      scope: { kind: 'feature', featureId: fixture.featureId },
    })
    assert.equal(featureScope.notifications.length, 1)
    assert.equal(featureScope.notifications[0]?.agentId, agent.id)
    assert.equal(featureScope.notifications[0]?.kind, 'agent-activity')
    assert.match(
      featureScope.notifications[0]?.title ?? '',
      /Inbox agent finished its turn/,
    )
    const agentScope = await listNotifications({
      root: fixture.root,
      scope: { kind: 'agent', featureId: fixture.featureId, agentId: agent.id },
    })
    assert.equal(agentScope.notifications.length, 1)
    const absentAgentScope = await listNotifications({
      root: fixture.root,
      scope: { kind: 'agent', featureId: fixture.featureId, agentId: otherAgent.id },
    })
    assert.equal(absentAgentScope.notifications.length, 0)

    const archived = await setNotificationsArchived({
      root: fixture.root,
      scope: { kind: 'feature', featureId: fixture.featureId },
      archived: true,
    })
    assert.equal(archived.unreadCount, 0)
    assert.equal(archived.archivedCount, 1)
    const remaining = await listNotifications({
      root: fixture.root,
      scope: { kind: 'global' },
    })
    assert.equal(remaining.notifications.length, 1)
    assert.equal(remaining.notifications[0]?.featureId, otherFeatureId)
    const archivedScopeList = await listNotifications({
      root: fixture.root,
      scope: { kind: 'feature', featureId: fixture.featureId },
      includeArchived: true,
    })
    assert.equal(archivedScopeList.notifications.length, 1)
    assert.ok(archivedScopeList.notifications[0]?.archivedAt)

    const restored = await setNotificationsArchived({
      root: fixture.root,
      scope: { kind: 'feature', featureId: fixture.featureId },
      archived: false,
      includeArchived: true,
    })
    assert.equal(restored.unreadCount, 1)
    assert.equal(restored.archivedCount, 0)

    // Reading keeps the entry in the inbox but drops it from the unread count.
    const read = await setNotificationsRead({
      root: fixture.root,
      scope: { kind: 'feature', featureId: fixture.featureId },
    })
    assert.equal(read.unreadCount, 0)
    assert.equal(read.notifications.length, 1)
    assert.ok(read.notifications[0]?.readAt)
    const globalAfterRead = await listNotifications({
      root: fixture.root,
      scope: { kind: 'global' },
    })
    assert.equal(globalAfterRead.notifications.length, 2)
    assert.equal(globalAfterRead.unreadCount, 1)

    await setAgentActivity({
      fixture,
      featureId: fixture.featureId,
      agentId: agent.id,
      at: '2026-01-15T12:00:02.000Z',
    })
    const third = await syncAgentActivityNotifications({ root: fixture.root })
    assert.equal(third.created.length, 1)
    const agentScopeAfter = await listNotifications({
      root: fixture.root,
      scope: { kind: 'agent', featureId: fixture.featureId, agentId: agent.id },
    })
    assert.equal(agentScopeAfter.notifications.length, 2)
    // A restart re-reads persisted records instead of recreating them.
    assert.equal(
      (await syncAgentActivityNotifications({ root: fixture.root })).created.length,
      0,
    )

    await setNotificationsArchived({
      root: fixture.root,
      scope: { kind: 'global' },
      archived: true,
    })
    assert.equal(
      (await listNotifications({ root: fixture.root, scope: { kind: 'global' } }))
        .notifications.length,
      0,
    )
    assert.equal(
      (
        await listNotifications({
          root: fixture.root,
          scope: { kind: 'global' },
          includeArchived: true,
        })
      ).notifications.length,
      3,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('creates one review agent and notification per verified plan and revision set', async () => {
  const { fixture, revision } = await setupVerifiedRepository()
  try {
    const [left, right] = await Promise.all([
      syncMergeReviews({ root: fixture.root }),
      syncMergeReviews({ root: fixture.root }),
    ])
    // Either concurrent call may win the race; together they create exactly one.
    assert.equal(left.created.length + right.created.length, 1)
    const reviews = await listMergeReviews({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(reviews.length, 1)
    const review = reviews[0]!
    assert.equal(review.status, 'awaiting-approval')
    assert.equal(review.targetBranch, 'main')
    assert.equal(review.planVersion, fixture.planVersion)
    assert.deepEqual(review.revisions, [{ taskId: 'T-01', revision }])

    const agents = await reviewAgents({ fixture })
    assert.equal(agents.length, 1)
    assert.equal(agents[0]?.id, review.agentId)
    assert.ok(
      agents[0]?.messages?.some(
        (message) =>
          message.text.includes(revision) && message.text.includes('local main'),
      ),
    )

    const notifications = await listNotifications({
      root: fixture.root,
      scope: { kind: 'global' },
    })
    assert.equal(notifications.notifications.length, 1)
    assert.equal(notifications.notifications[0]?.kind, 'merge-review')
    assert.equal(notifications.notifications[0]?.reviewId, review.id)
    assert.equal(notifications.notifications[0]?.agentId, review.agentId)

    const restarted = await syncMergeReviews({ root: fixture.root })
    assert.equal(restarted.created.length, 0)
    assert.equal(
      (await listMergeReviews({ root: fixture.root, featureId: fixture.featureId }))
        .length,
      1,
    )
    assert.equal((await reviewAgents({ fixture })).length, 1)

    const nextRevision = await commitWork({
      root: fixture.root,
      content: 'verified work v2',
    })
    await markVerified({ fixture, revision: nextRevision })
    const changed = await syncMergeReviews({ root: fixture.root })
    assert.equal(changed.created.length, 1)
    const all = await listMergeReviews({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(all.length, 2)
    const newest = all.find(
      (candidate) => candidate.revisions[0]?.revision === nextRevision,
    )
    assert.ok(newest)
    assert.equal(newest.status, 'awaiting-approval')
    const previous = all.find((candidate) => candidate.id !== newest.id)
    assert.equal(previous?.status, 'superseded')
    assert.equal((await reviewAgents({ fixture })).length, 2)

    const activeNotifications = await listNotifications({
      root: fixture.root,
      scope: { kind: 'feature', featureId: fixture.featureId },
    })
    assert.equal(activeNotifications.notifications.length, 1)
    assert.equal(activeNotifications.notifications[0]?.reviewId, newest.id)
    const archivedNotifications = await listNotifications({
      root: fixture.root,
      scope: { kind: 'feature', featureId: fixture.featureId },
      includeArchived: true,
    })
    assert.equal(archivedNotifications.notifications.length, 2)
    assert.equal(archivedNotifications.archivedCount, 1)
  } finally {
    await fixture.cleanup()
  }
})

test('requires explicit, revision-bound approval before an approved local merge', async () => {
  const { fixture, base } = await setupVerifiedRepository()
  try {
    await syncMergeReviews({ root: fixture.root })
    const review = (
      await listMergeReviews({ root: fixture.root, featureId: fixture.featureId })
    )[0]!
    const premature = await mergeApprovedReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: review.id,
      approvedBy: 'tester',
    })
    assert.equal(premature.status, 'blocked')
    assert.match(premature.reason ?? '', /explicitly approved/)
    assert.equal(git({ root: fixture.root, args: ['rev-parse', 'main'] }), base)

    const wrongRevisions = await approveMergeReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: review.id,
      approvedBy: 'tester',
      expectedPlanVersion: review.planVersion,
      expectedRevisionKey: 'deadbeefdeadbeef',
    })
    assert.equal(wrongRevisions.status, 'blocked')
    const wrongPlan = await approveMergeReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: review.id,
      approvedBy: 'tester',
      expectedPlanVersion: 'v1-stale',
      expectedRevisionKey: review.revisionKey,
    })
    assert.equal(wrongPlan.status, 'blocked')
    assert.equal(git({ root: fixture.root, args: ['rev-parse', 'main'] }), base)

    const approved = await approveMergeReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: review.id,
      approvedBy: 'tester',
      expectedPlanVersion: review.planVersion,
      expectedRevisionKey: review.revisionKey,
    })
    assert.equal(approved.status, 'approved')
    assert.equal(approved.review.approval?.approvedBy, 'tester')
    assert.equal(approved.review.approval?.revisionKey, review.revisionKey)
    // Approval alone never mutates the repository.
    assert.equal(git({ root: fixture.root, args: ['rev-parse', 'main'] }), base)

    const otherActor = await mergeApprovedReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: review.id,
      approvedBy: 'someone-else',
    })
    assert.equal(otherActor.status, 'blocked')
    assert.match(otherActor.reason ?? '', /approved by tester/)
    assert.equal(git({ root: fixture.root, args: ['rev-parse', 'main'] }), base)

    const nextRevision = await commitWork({
      root: fixture.root,
      content: 'changed after approval',
    })
    await markVerified({ fixture, revision: nextRevision })
    const stale = await mergeApprovedReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: review.id,
      approvedBy: 'tester',
    })
    assert.equal(stale.status, 'blocked')
    assert.match(stale.reason ?? '', /no longer matches/)
    assert.equal(stale.review.approval, undefined)
    assert.equal(git({ root: fixture.root, args: ['rev-parse', 'main'] }), base)

    const resynced = await syncMergeReviews({ root: fixture.root })
    assert.equal(resynced.created.length, 1)
    const fresh = (
      await listMergeReviews({ root: fixture.root, featureId: fixture.featureId })
    ).find((candidate) => candidate.revisions[0]?.revision === nextRevision)
    assert.ok(fresh)
    assert.notEqual(fresh.revisionKey, review.revisionKey)
    const freshApproved = await approveMergeReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: fresh.id,
      approvedBy: 'tester',
      expectedPlanVersion: fresh.planVersion,
      expectedRevisionKey: fresh.revisionKey,
    })
    assert.equal(freshApproved.status, 'approved')
    const merged = await mergeApprovedReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: fresh.id,
      approvedBy: 'tester',
      expectedPlanVersion: fresh.planVersion,
      expectedRevisionKey: fresh.revisionKey,
    })
    assert.equal(merged.status, 'merged')
    assert.equal(merged.review.mergedRevision, nextRevision)
    assert.equal(git({ root: fixture.root, args: ['rev-parse', 'main'] }), nextRevision)
    assert.equal(
      (await listMergeReviews({ root: fixture.root, featureId: fixture.featureId })).find(
        (candidate) => candidate.id === fresh.id,
      )?.status,
      'merged',
    )
    assert.equal(
      (
        await listNotifications({
          root: fixture.root,
          scope: { kind: 'feature', featureId: fixture.featureId },
        })
      ).notifications.length,
      0,
    )

    const agents = await reviewAgents({ fixture })
    assert.ok(
      agents.some((agent) =>
        agent.messages?.some((message) =>
          message.text.includes(
            `Merged the approved verified revisions into local main at ${nextRevision}`,
          ),
        ),
      ),
    )

    const restarted = await syncMergeReviews({ root: fixture.root })
    assert.equal(
      restarted.reviews.find((candidate) => candidate.id === fresh.id)?.status,
      'merged',
    )
    // Repeat merge is idempotent and never moves main again.
    const again = await mergeApprovedReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: fresh.id,
      approvedBy: 'tester',
    })
    assert.equal(again.status, 'merged')
    assert.equal(git({ root: fixture.root, args: ['rev-parse', 'main'] }), nextRevision)
  } finally {
    await fixture.cleanup()
  }
})

test('dirty worktrees and diverged local main stop safely without touching the repository', async () => {
  const { fixture, revision, base } = await setupVerifiedRepository()
  try {
    await syncMergeReviews({ root: fixture.root })
    const review = (
      await listMergeReviews({ root: fixture.root, featureId: fixture.featureId })
    )[0]!
    await approveMergeReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: review.id,
      approvedBy: 'tester',
      expectedPlanVersion: review.planVersion,
      expectedRevisionKey: review.revisionKey,
    })

    await writeFile(join(fixture.root, 'src/workflow.ts'), 'uncommitted edit')
    const dirty = await mergeApprovedReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: review.id,
      approvedBy: 'tester',
    })
    assert.equal(dirty.status, 'blocked')
    assert.match(dirty.reason ?? '', /uncommitted/)
    assert.equal(git({ root: fixture.root, args: ['rev-parse', 'main'] }), base)
    git({ root: fixture.root, args: ['checkout', '--', 'src/workflow.ts'] })
    assert.equal(git({ root: fixture.root, args: ['rev-parse', 'main'] }), base)
    // The blocked review self-heals once the working tree is clean again.
    await syncMergeReviews({ root: fixture.root })
    assert.equal(
      (await listMergeReviews({ root: fixture.root, featureId: fixture.featureId }))[0]
        ?.status,
      'approved',
    )

    git({ root: fixture.root, args: ['checkout', 'main'] })
    await commitWork({
      root: fixture.root,
      content: 'main only work',
      path: 'src/main-only.ts',
    })
    const divergedMain = git({ root: fixture.root, args: ['rev-parse', 'main'] })
    git({ root: fixture.root, args: ['checkout', 'feature'] })

    const diverged = await mergeApprovedReview({
      root: fixture.root,
      featureId: fixture.featureId,
      reviewId: review.id,
      approvedBy: 'tester',
    })
    assert.equal(diverged.status, 'blocked')
    assert.match(diverged.reason ?? '', /diverged/)
    assert.equal(git({ root: fixture.root, args: ['rev-parse', 'main'] }), divergedMain)
    assert.notEqual(divergedMain, revision)
    assert.equal(
      (await listMergeReviews({ root: fixture.root, featureId: fixture.featureId }))[0]
        ?.status,
      'blocked',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('review request identifies the feature, target and revisions before any approval', async () => {
  const { fixture, revision, base } = await setupVerifiedRepository()
  try {
    await syncMergeReviews({ root: fixture.root })
    const review = (
      await listMergeReviews({ root: fixture.root, featureId: fixture.featureId })
    )[0]!
    assert.equal(review.featureTitle, fixture.feature.title)
    assert.equal(review.targetBranch, 'main')
    assert.match(review.summary, /Sample Feature/)
    assert.match(review.summary, /local main/)
    assert.match(review.summary, new RegExp(revision))
    assert.match(review.summary, /No merge has happened yet/)
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    const agent = (state.featureAgents ?? []).find(
      (candidate) => candidate.id === review.agentId,
    )
    assert.ok(
      agent?.messages?.some(
        (message) =>
          message.text.includes(revision) && message.text.includes('local main'),
      ),
    )
    assert.equal(git({ root: fixture.root, args: ['rev-parse', 'main'] }), base)
  } finally {
    await fixture.cleanup()
  }
})

test('notification targets navigate to the owning feature agent and fall back to the feature', () => {
  const features = [
    { id: 'feature-a', agents: [{ id: 'agent-a' }] },
    { id: 'feature-b', agents: [] },
  ]
  assert.deepEqual(
    resolveNotificationTarget({
      notification: { featureId: 'feature-a', agentId: 'agent-a' },
      features,
    }),
    { featureId: 'feature-a', agentId: 'agent-a' },
  )
  assert.deepEqual(
    resolveNotificationTarget({
      notification: { featureId: 'feature-b', agentId: 'agent-missing' },
      features,
    }),
    { featureId: 'feature-b', agentId: null },
  )
  assert.deepEqual(
    resolveNotificationTarget({ notification: { featureId: 'feature-b' }, features }),
    { featureId: 'feature-b', agentId: null },
  )
  assert.equal(
    resolveNotificationTarget({ notification: { featureId: 'missing' }, features }),
    undefined,
  )
})

test('notification popover exposes an accessible, keyboard-reachable bell trigger in all three scopes', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { NotificationPopover } =
    await import('../src/app/shells/NotificationPopover/NotificationPopover')
  const scopes = [
    { kind: 'global' as const },
    { kind: 'feature' as const, featureId: 'feature-a' },
    { kind: 'agent' as const, featureId: 'feature-a', agentId: 'agent-a' },
  ]
  scopes.forEach((scope) => {
    const html = renderToStaticMarkup(
      createElement(NotificationPopover, {
        scope,
        onOpen: () => undefined,
      }),
    )
    assert.match(html, /aria-label="Open notifications"/)
    assert.match(html, /aria-haspopup="dialog"/)
    assert.match(html, /title="Notifications"/)
    assert.match(html, /<button/)
    // The shared Button applies the focus-visible ring used by the rest of the app.
    assert.match(html, /focus-visible/)
  })
})
