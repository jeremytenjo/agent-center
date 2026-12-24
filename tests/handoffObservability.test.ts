import assert from 'node:assert/strict'
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { createAgentConversation } from '../src/core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { runGitOrThrow } from '../src/core/git/runGit/runGit'
import { authorizeInitiative } from '../src/modules/handoffs/core/initiativeAuthorization/initiativeAuthorization'
import {
  createHandoff,
  createHandoffRevision,
  assignHandoffDestination,
} from '../src/modules/handoffs/core/handoffs/handoffs'
import {
  createInitiative,
  requestInitiativeAuthorization,
} from '../src/modules/handoffs/core/initiatives/initiatives'
import {
  finishHandoffRun,
  reserveHandoffRun,
  startHandoffRun,
} from '../src/modules/handoffs/core/handoffRuns/handoffRuns'
import { getHandoffView } from '../src/modules/handoffs/core/handoffViews/handoffViews'
import { openHandoffStore } from '../src/modules/handoffs/core/handoffWork/handoffWork'
import {
  readHandoffRunSnapshot,
  saveHandoffRunSnapshot,
} from '../src/modules/handoffs/core/handoffRunSnapshots/handoffRunSnapshots'
import { requestHandoffDispatch } from '../src/modules/handoffs/core/handoffDispatch/handoffDispatch'
import { settleRemovedConversation } from '../src/modules/handoffs/core/conversationRemoval/conversationRemoval'
import { submitHandoffReport } from '../src/modules/handoffs/core/handoffReports/handoffReports'
import {
  parseDiffLineCounts,
  resolveSafeWorkspaceFile,
  safeArtifactMime,
  validatePreviewUrl,
} from '../src/modules/handoffs/server/handoffObservability/artifactSecurity'
import { buildRunArtifacts } from '../src/modules/handoffs/server/handoffObservability/buildRunArtifacts'
import { buildRunFileDiff } from '../src/modules/handoffs/server/handoffObservability/buildRunFileDiff/buildRunFileDiff'
import { buildRunExecution } from '../src/modules/handoffs/server/handoffObservability/buildRunExecution'
import { canonicalWorkspaceKey } from '../src/server/agents/runtimeRecovery/utils/workspaceCoordination/utils/workspaceBlocker/workspaceBlocker'
import { createWorkspaceCoordinator } from '../src/server/agents/runtimeRecovery/utils/workspaceCoordination/workspaceCoordination'
import { readWorkspaceQueue } from '../src/server/agents/runtimeRecovery/utils/workspaceCoordination/utils/workspaceQueue/workspaceQueue'
import { resolveExecutionSelection } from '../src/modules/handoffs/ui/HandoffsPanel/utils/resolveExecutionSelection/resolveExecutionSelection'
import { MANAGER_AGENT_TYPE_ID } from '../src/schemas/agentType.schema'

async function tempGitRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'ac-handoff-obs-'))
  await runGitOrThrow({ root, args: ['init', '-b', 'main'] })
  await runGitOrThrow({ root, args: ['config', 'user.name', 'Test User'] })
  await runGitOrThrow({ root, args: ['config', 'user.email', 'test@example.com'] })
  await writeFile(join(root, 'README.md'), '# test\n')
  await runGitOrThrow({ root, args: ['add', '.'] })
  await runGitOrThrow({ root, args: ['commit', '-m', 'init'] })
  return root
}

async function setupAuthorizedHandoff(root: string) {
  const manager = await createAgentConversation({
    root,
    input: { typeId: MANAGER_AGENT_TYPE_ID, title: 'Manager' },
  })
  const impl = await createAgentConversation({
    root,
    input: { typeId: 'task', title: 'Implementation' },
  })
  const { initiative } = await createInitiative({
    root,
    input: {
      managerConversationId: manager.id,
      title: 'Observability Initiative',
      objective: 'Verify Phase 4 execution observability',
      scope: {
        scope: 'Add observability',
        requirements: ['Track execution'],
        acceptanceCriteria: ['Artifacts inspectable'],
      },
    },
  })
  await requestInitiativeAuthorization({
    root,
    initiativeId: initiative.id,
    expectedScopeVersion: 1,
  })
  await authorizeInitiative({
    root,
    initiativeId: initiative.id,
    trustedHost: true,
    input: {
      confirmHuman: true,
      authorizedBy: 'Test Human',
      expectedScopeVersion: 1,
    },
  })
  const { handoff } = await createHandoff({
    root,
    input: {
      initiativeId: initiative.id,
      title: 'Implement metrics',
      objective: 'Add metrics endpoint',
      revision: {
        objective: 'Add metrics endpoint',
        instructions: 'Write src/metrics.ts and test it.',
      },
    },
  })
  await assignHandoffDestination({
    root,
    handoffId: handoff.id,
    actor: { kind: 'system', reason: 'test' },
    input: { conversationId: impl.id, expectedConversationId: null },
  })
  await requestHandoffDispatch({
    root,
    callerConversationId: manager.id,
    handoffId: handoff.id,
  })
  const { run } = await reserveHandoffRun({ root, handoffId: handoff.id })
  return { manager, impl, initiative, handoff, run }
}

test('shared workspace coordination serializes manual turns against active handoffs and drains on release', async () => {
  const root = await tempGitRepo()
  const { impl, run } = await setupAuthorizedHandoff(root)
  const manual = await createAgentConversation({
    root,
    input: { typeId: 'task', title: 'Manual chat' },
  })
  // Both conversations default to shared checkout (agentWorktree === false).
  assert.equal(
    canonicalWorkspaceKey({ root, conversation: impl }).workspaceKey,
    canonicalWorkspaceKey({ root, conversation: manual }).workspaceKey,
  )

  const started: { conversationId: string; message: string }[] = []
  const active = new Set<string>()
  const locks = new Map<string, Promise<unknown>>()
  const withLock = async <T>(key: string, action: () => Promise<T>): Promise<T> => {
    const prev = locks.get(key) ?? Promise.resolve()
    const next = prev.then(action, action)
    locks.set(
      key,
      next.catch(() => undefined),
    )
    return next
  }

  const coordinator = createWorkspaceCoordinator({
    root,
    withLock,
    activeConversationIds: () => Array.from(active),
    isConversationBusy: (id) => active.has(id),
    isOwnershipUncertain: async () => false,
    startTurn: async (args) => {
      started.push({ conversationId: args.conversationId, message: args.message })
      active.add(args.conversationId)
      return { delivered: true }
    },
  })

  // Active handoff run (reserved/running) blocks a manual turn in the shared checkout and queues it durably.
  const first = await coordinator.sendOrQueue({
    conversationId: manual.id,
    message: 'Check files please',
  })
  assert.equal(first.delivered, false)
  assert.equal(first.queued, true)
  assert.match(first.waitingReason ?? '', /shared project checkout/i)
  assert.equal((await readWorkspaceQueue({ root })).entries.length, 1)

  // Finish the handoff run, freeing the shared checkout.
  await startHandoffRun({ root, runId: run.id, references: {} })
  await finishHandoffRun({ root, runId: run.id, outcome: { status: 'completed' } })

  // Draining starts the queued manual turn!
  await coordinator.drainQueue()
  assert.equal(started.length, 1)
  assert.equal(started[0]?.conversationId, manual.id)
  assert.equal((await readWorkspaceQueue({ root })).entries.length, 0)

  // While the manual turn is active, a handoff workspace check sees the shared checkout is busy.
  const wsCheck = await coordinator.checkWorkspace({ usesWorktree: false })
  assert.equal(wsCheck.busy, true)
  assert.match(wsCheck.reason ?? '', /Another agent conversation/i)

  // An isolated worktree check is NOT blocked by the shared checkout!
  const isolatedCheck = await coordinator.checkWorkspace({
    conversationId: 'isolated-conv',
    usesWorktree: true,
  })
  assert.equal(isolatedCheck.busy, false)

  // Retiring a queued conversation cleans up its queue entries.
  const manual2 = await createAgentConversation({
    root,
    input: { typeId: 'task', title: 'Manual 2' },
  })
  const second = await coordinator.sendOrQueue({
    conversationId: manual2.id,
    message: 'Will be cancelled',
  })
  assert.equal(second.queued, true)
  await coordinator.onConversationRetired(manual2.id)
  assert.equal((await readWorkspaceQueue({ root })).entries.length, 0)
})

test('execution attribution isolates reused conversations from unrelated manual turns and later runs', async () => {
  const root = await tempGitRepo()
  const { manager, impl, initiative, handoff, run } = await setupAuthorizedHandoff(root)

  const afterInstr = await appendAgentConversationMessages({
    root,
    id: impl.id,
    messages: [
      {
        role: 'user',
        text: 'Dispatched instructions for run 1',
        handoff: {
          kind: 'instructions',
          runId: run.id,
          handoffId: handoff.id,
          initiativeId: initiative.id,
          revision: 1,
          handoffTitle: handoff.title,
          managerConversationId: manager.id,
        },
      },
    ],
  })
  const instrId = afterInstr.messages.at(-1)!.id
  await startHandoffRun({
    root,
    runId: run.id,
    references: {
      instructionMessageId: instrId,
      modelId: 'claude-sonnet-4',
      runtimeKind: 'claude',
    },
  })

  // Append agent reply with file change diff, then an UNRELATED manual user turn + reply!
  await appendAgentConversationMessages({
    root,
    id: impl.id,
    messages: [
      {
        role: 'agent',
        text: 'Implemented metrics endpoint.',
        changes: [
          {
            path: 'src/metrics.ts',
            kind: 'added',
            diff: '@@ -0,0 +1,2 @@\n+export const ok = true\n+export const v = 1\n',
          },
        ],
      },
      { role: 'user', text: 'Unrelated manual user message' },
      { role: 'agent', text: 'Unrelated manual agent response' },
    ],
  })

  await saveHandoffRunSnapshot({
    root,
    runId: run.id,
    conversationId: impl.id,
    activities: [
      { type: 'agentPlan', items: [{ step: 'Write metrics', status: 'completed' }] },
      {
        type: 'commandExecution',
        id: 'cmd-1',
        command: 'npm test',
        exitCode: 0,
        status: 'completed',
        aggregatedOutput: 'All 4 tests passed.',
      },
    ],
  })

  await finishHandoffRun({ root, runId: run.id, outcome: { status: 'completed' } })

  const { execution } = await buildRunExecution({
    root,
    handoffId: handoff.id,
    runId: run.id,
    inspectConversation: async () => null,
  })
  assert.equal(execution.attribution, 'exact')
  assert.equal(execution.live, false)
  assert.equal(execution.turns.length, 2)
  assert.equal(
    execution.turns.some((t) => t.text.includes('Unrelated manual')),
    false,
  )
  assert.equal(execution.plan?.length, 1)
  assert.equal(execution.plan?.[0]?.step, 'Write metrics')
  assert.equal(execution.activities.length, 2)

  // Purging deleted conversation removes cached snapshot so deleted content is not retained.
  await settleRemovedConversation({ root, conversationId: impl.id, reason: 'deleted' })
  const { store } = await openHandoffStore({ root })
  assert.equal(readHandoffRunSnapshot({ store, runId: run.id }).snapshot, null)
})

test('artifact security rejects traversal, symlinks, unsafe URLs, and correlates files + tests with provenance', async () => {
  const root = await tempGitRepo()
  const outsideDir = await mkdtemp(join(tmpdir(), 'ac-outside-'))
  await writeFile(join(outsideDir, 'secret.txt'), 'TOP_SECRET')
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'src', 'metrics.ts'), 'export const ok = true\n')
  await writeFile(join(root, 'shot.png'), Buffer.from([137, 80, 78, 71]))
  await symlink(join(outsideDir, 'secret.txt'), join(root, 'escape-link.txt'))

  // Security unit checks
  assert.equal(
    resolveSafeWorkspaceFile({ workspaceDir: root, rawPath: '/etc/passwd' }).ok,
    false,
  )
  assert.equal(
    resolveSafeWorkspaceFile({ workspaceDir: root, rawPath: '../../secret.txt' }).ok,
    false,
  )
  assert.equal(
    resolveSafeWorkspaceFile({ workspaceDir: root, rawPath: 'escape-link.txt' }).ok,
    false,
  )
  assert.equal(
    resolveSafeWorkspaceFile({ workspaceDir: root, rawPath: 'src/metrics.ts' }).ok,
    true,
  )
  assert.equal(validatePreviewUrl({ raw: 'javascript:alert(1)' }).ok, false)
  assert.equal(validatePreviewUrl({ raw: 'file:///etc/passwd' }).ok, false)
  assert.equal(validatePreviewUrl({ raw: 'http://localhost:5174' }).ok, true)
  assert.equal(safeArtifactMime({ path: 'report.html' }).inlineSafe, false)
  assert.equal(safeArtifactMime({ path: 'shot.png' }).inlineSafe, true)
  assert.deepEqual(
    parseDiffLineCounts({ diff: '@@ -1,1 +1,2 @@\n-old\n+new1\n+new2\n' }),
    { addedLines: 2, removedLines: 1 },
  )

  // Full artifact read model check
  const { manager, impl, initiative, handoff, run } = await setupAuthorizedHandoff(root)
  const afterInstr = await appendAgentConversationMessages({
    root,
    id: impl.id,
    messages: [
      {
        role: 'user',
        text: 'Instructions',
        handoff: {
          kind: 'instructions',
          runId: run.id,
          handoffId: handoff.id,
          initiativeId: initiative.id,
          revision: 1,
          handoffTitle: handoff.title,
          managerConversationId: manager.id,
        },
      },
      {
        role: 'agent',
        text: 'Done',
        changes: [
          {
            path: 'src/metrics.ts',
            kind: 'added',
            diff: '@@ -0,0 +1,1 @@\n+export const ok = true\n',
          },
        ],
      },
    ],
  })
  await startHandoffRun({
    root,
    runId: run.id,
    references: { instructionMessageId: afterInstr.messages[0]!.id },
  })
  await saveHandoffRunSnapshot({
    root,
    runId: run.id,
    conversationId: impl.id,
    activities: [
      {
        type: 'commandExecution',
        command: 'npm test',
        exitCode: 0,
        status: 'completed',
        aggregatedOutput: 'ok 1 - metrics',
      },
    ],
  })
  await submitHandoffReport({
    root,
    callerConversationId: impl.id,
    runId: run.id,
    input: {
      outcome: 'completed',
      summary: 'Added metrics',
      filesChanged: ['src/metrics.ts', '../outside.ts'],
      tests: [{ command: 'npm test', result: 'passed', details: '1 passing' }],
      artifacts: [
        'shot.png',
        'missing.png',
        'escape-link.txt',
        'http://localhost:5174',
        'javascript:alert(1)',
      ],
    },
  })
  await finishHandoffRun({ root, runId: run.id, outcome: { status: 'completed' } })

  const { artifacts } = await buildRunArtifacts({
    root,
    handoffId: handoff.id,
    runId: run.id,
  })

  // Deduplicated src/metrics.ts carries both runtime_observed and agent_reported provenance
  const metricsFile = artifacts.files.find((f) => f.path === 'src/metrics.ts')
  assert.ok(metricsFile)
  assert.deepEqual(metricsFile.provenance.sort(), ['agent_reported', 'runtime_observed'])
  assert.equal(metricsFile.addedLines, 1)
  assert.equal(metricsFile.diffSource, 'turn_diff')

  // Traversal file is flagged with validationNote and cannot be opened
  const badFile = artifacts.files.find((f) => f.path === '../outside.ts')
  assert.ok(badFile)
  assert.equal(badFile.canOpenInEditor, false)
  assert.ok(badFile.validationNote)

  // Test correlation
  assert.equal(artifacts.tests.summary.totalReported, 1)
  assert.equal(artifacts.tests.summary.runtimeCorrelated, 1)
  assert.equal(artifacts.tests.items[0]?.runtimeEvidence?.exitCode, 0)

  // Screenshots: shot.png available, missing.png marked unavailable
  assert.equal(artifacts.screenshots.length, 2)
  assert.equal(artifacts.screenshots.find((s) => s.label === 'shot.png')?.available, true)
  assert.equal(
    artifacts.screenshots.find((s) => s.label === 'missing.png')?.available,
    false,
  )

  // Browser preview accepted, javascript: URL & symlink escape rejected into otherArtifacts
  assert.equal(artifacts.browserPreviews.length, 1)
  assert.equal(artifacts.browserPreviews[0]?.url, 'http://localhost:5174/')
  assert.ok(
    artifacts.otherArtifacts.some(
      (o) => o.validationStatus === 'rejected_outside_workspace',
    ),
  )
  assert.ok(artifacts.otherArtifacts.some((o) => o.validationStatus === 'unsafe_url'))

  // Lazy diff endpoint returns exact turn_diff and rejects path traversal
  const { diff } = await buildRunFileDiff({
    root,
    handoffId: handoff.id,
    runId: run.id,
    path: 'src/metrics.ts',
    source: 'turn_diff',
  })
  assert.equal(diff.isCurrentWorktree, false)
  assert.match(diff.diff, /export const ok = true/)
  await assert.rejects(() =>
    buildRunFileDiff({
      root,
      handoffId: handoff.id,
      runId: run.id,
      path: '../../secret.txt',
      source: 'current_worktree',
    }),
  )
})

test('resolveExecutionSelection preserves historical selections when new revisions arrive', async () => {
  const root = await tempGitRepo()
  const { handoff, run: run1 } = await setupAuthorizedHandoff(root)
  await startHandoffRun({ root, runId: run1.id, references: {} })
  await finishHandoffRun({
    root,
    runId: run1.id,
    outcome: { status: 'failed', failure: 'boom' },
  })
  await createHandoffRevision({
    root,
    handoffId: handoff.id,
    input: {
      expectedRevision: 1,
      objective: 'Retry metrics',
      instructions: 'Fix boom and retry',
      reason: 'First attempt failed',
    },
  })
  const rawView = await getHandoffView({ root, handoffId: handoff.id })
  const view = { ...rawView, conversations: {} }

  // Default selects Revision 2 (current) with no runs yet
  const def = resolveExecutionSelection({
    view,
    selectedRevision: null,
    selectedRunId: null,
  }).selection
  assert.equal(def.revision?.revision, 2)
  assert.equal(def.run, null)
  assert.equal(def.isViewingHistorical, false)

  // Selecting historical Attempt 1 keeps Revision 1 pinned
  const hist = resolveExecutionSelection({
    view,
    selectedRevision: 1,
    selectedRunId: run1.id,
  }).selection
  assert.equal(hist.revision?.revision, 1)
  assert.equal(hist.run?.id, run1.id)
  assert.equal(hist.attemptNumber, 1)
  assert.equal(hist.isViewingHistorical, true)

  // Invalid restored runId recovers gracefully to current revision
  const recovered = resolveExecutionSelection({
    view,
    selectedRevision: 99,
    selectedRunId: '00000000-0000-0000-0000-000000000000',
  }).selection
  assert.equal(recovered.revision?.revision, 2)
  assert.equal(recovered.isViewingHistorical, false)
})

test('Phase 6: an unchanged run capture keeps the stored snapshot instead of rewriting it', async () => {
  const root = await tempGitRepo()
  {
    const { impl, run } = await setupAuthorizedHandoff(root)
    const runId = run.id
    const conversationId = impl.id
    const activities = [
      { id: 'a1', kind: 'command', command: 'npm test', status: 'completed' },
    ]
    await saveHandoffRunSnapshot({ root, runId, conversationId, activities })
    const { store } = await openHandoffStore({ root })
    const stored = () =>
      store.database
        .prepare('SELECT captured_at FROM handoff_run_snapshots WHERE run_id = ?')
        .get(runId) as { captured_at: string }
    const first = stored().captured_at
    await new Promise((resolve) => setTimeout(resolve, 5))
    await saveHandoffRunSnapshot({ root, runId, conversationId, activities })
    assert.equal(stored().captured_at, first, 'the same activity is not rewritten')
    await saveHandoffRunSnapshot({
      root,
      runId,
      conversationId,
      activities: [...activities, { id: 'a2', kind: 'command', command: 'npm run lint' }],
    })
    assert.notEqual(stored().captured_at, first, 'new activity is stored')
  }
})
