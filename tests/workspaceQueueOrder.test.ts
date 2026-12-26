import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { createAgentConversation } from '../src/core/agents/agentConversations/agentConversations'
import { runGitOrThrow } from '../src/core/git/runGit/runGit'
import { createWorkspaceCoordinator } from '../src/server/agents/runtimeRecovery/utils/workspaceCoordination/workspaceCoordination'
import {
  enqueueWorkspaceTurn,
  readWorkspaceQueue,
} from '../src/server/agents/runtimeRecovery/utils/workspaceCoordination/utils/workspaceQueue/workspaceQueue'

async function tempGitRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'ac-workspace-queue-'))
  await runGitOrThrow({ root, args: ['init', '-b', 'main'] })
  await runGitOrThrow({ root, args: ['config', 'user.name', 'Test User'] })
  await runGitOrThrow({ root, args: ['config', 'user.email', 'test@example.com'] })
  await writeFile(join(root, 'README.md'), '# test\n')
  await runGitOrThrow({ root, args: ['add', '.'] })
  await runGitOrThrow({ root, args: ['commit', '-m', 'init'] })
  return root
}

const withLock = (() => {
  const locks = new Map<string, Promise<unknown>>()
  return async <T>(key: string, action: () => Promise<T>): Promise<T> => {
    const next = (locks.get(key) ?? Promise.resolve()).then(action, action)
    locks.set(
      key,
      next.catch(() => undefined),
    )
    return next
  }
})()

test('queued turns start in the order they were sent when the checkout frees up mid-drain', async () => {
  const root = await tempGitRepo()
  const other = await createAgentConversation({
    root,
    input: { typeId: 'task', title: 'Other agent' },
  })
  const waiting = await createAgentConversation({
    root,
    input: { typeId: 'task', title: 'Waiting agent' },
  })
  const started: string[] = []
  const active = new Set<string>([other.id])
  // The other agent's turn ends right after the first queued entry is checked,
  // the way a turn finishes while a drain pass is between entries.
  let checksUntilOtherFinishes = Number.POSITIVE_INFINITY
  const coordinator = createWorkspaceCoordinator({
    root,
    withLock,
    activeConversationIds: () => {
      const ids = Array.from(active)
      checksUntilOtherFinishes -= 1
      if (checksUntilOtherFinishes <= 0) active.delete(other.id)
      return ids
    },
    isConversationBusy: (id) => active.has(id),
    isOwnershipUncertain: async () => false,
    startTurn: async (args) => {
      started.push(args.message)
      active.add(args.conversationId)
      return { delivered: true }
    },
  })

  for (const message of ['first', 'second', 'third']) {
    const result = await coordinator.sendOrQueue({ conversationId: waiting.id, message })
    assert.equal(result.queued, true)
  }
  assert.equal(
    (await coordinator.waitingFor(waiting.id)).waitingOnConversationId,
    other.id,
    'the waiting chat knows which conversation holds the checkout',
  )

  checksUntilOtherFinishes = 1
  await coordinator.drainQueue()
  assert.deepEqual(started, [], 'a later turn must not jump ahead of one told to wait')

  await coordinator.drainQueue()
  assert.deepEqual(started, ['first'])
  assert.deepEqual(
    (await readWorkspaceQueue({ root })).entries.map((entry) => entry.message),
    ['second', 'third'],
  )
})

test('a turn queued while a drain pass runs is kept', async () => {
  const root = await tempGitRepo()
  const waiting = await createAgentConversation({
    root,
    input: { typeId: 'task', title: 'Waiting agent' },
  })
  const late = await createAgentConversation({
    root,
    input: { typeId: 'task', title: 'Late agent' },
  })
  await enqueueWorkspaceTurn({
    root,
    entry: {
      conversationId: waiting.id,
      workspaceKey: root,
      message: 'queued before the pass',
      reason: 'Another agent conversation is using the shared project checkout.',
    },
  })
  const coordinator = createWorkspaceCoordinator({
    root,
    withLock,
    activeConversationIds: () => [],
    isConversationBusy: () => false,
    isOwnershipUncertain: async () => false,
    startTurn: async () => {
      // Someone sends to another conversation while this turn is starting.
      await enqueueWorkspaceTurn({
        root,
        entry: {
          conversationId: late.id,
          workspaceKey: root,
          message: 'queued during the pass',
          reason: 'Another agent conversation is using the shared project checkout.',
        },
      })
      return { delivered: true }
    },
  })

  await coordinator.drainQueue()
  assert.deepEqual(
    (await readWorkspaceQueue({ root })).entries.map((entry) => entry.message),
    ['queued during the pass'],
  )
})

test('continueQueued starts the first queued turn even while another chat holds the shared checkout', async () => {
  const root = await tempGitRepo()
  const other = await createAgentConversation({
    root,
    input: { typeId: 'task', title: 'Other agent' },
  })
  const waiting = await createAgentConversation({
    root,
    input: { typeId: 'task', title: 'Waiting agent' },
  })
  const started: string[] = []
  const active = new Set<string>([other.id])
  const coordinator = createWorkspaceCoordinator({
    root,
    withLock,
    activeConversationIds: () => Array.from(active),
    isConversationBusy: (id) => active.has(id),
    isOwnershipUncertain: async () => false,
    startTurn: async (args) => {
      started.push(args.message)
      active.add(args.conversationId)
      return { delivered: true }
    },
  })

  for (const message of ['first', 'second']) {
    const result = await coordinator.sendOrQueue({ conversationId: waiting.id, message })
    assert.equal(result.queued, true)
  }

  const continued = await coordinator.continueQueued({ conversationId: waiting.id })
  assert.equal(continued.delivered, true)
  assert.deepEqual(started, ['first'])
  assert.deepEqual(
    (await readWorkspaceQueue({ root })).entries.map((entry) => entry.message),
    ['second'],
  )

  const duplicate = await coordinator.continueQueued({ conversationId: waiting.id })
  assert.equal(duplicate.delivered, false)
})
