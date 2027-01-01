import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  readJournal,
  saveJournal,
  type Journal,
} from '../src/server/agents/runtimeRecovery/runtimeJournal/runtimeJournal'
import { handleConversationMethod } from '../src/server/agents/runtimeRecovery/utils/handleConversationMethod/handleConversationMethod'

const conversationId = 'conversation-1'

function journal(status: Journal['status']): Journal {
  const at = new Date().toISOString()
  return {
    version: 1,
    runId: 'run-1',
    featureId: '@conversation',
    agentId: conversationId,
    ownerPid: process.pid,
    status,
    startedAt: at,
    updatedAt: at,
    events: [{ type: status, at }],
  }
}

async function inspectWith(status: Journal['status']) {
  const root = await mkdtemp(join(tmpdir(), 'ac-stopped-run-'))
  try {
    await saveJournal({ root, journal: journal(status) })
    const inspected = (await handleConversationMethod({
      root,
      method: 'conversationInspect',
      args: { conversationId },
      conversations: {
        inspect: async () => ({ busy: false, conversation: { messages: [] } }),
      } as never,
      genericActive: new Map(),
      workspace: { waitingFor: async () => ({}) } as never,
      withAgentLock: (_id, action) => action(),
      isProcessAlive: () => false,
      stopConversation: async () => ({ stopped: true }),
      onConversationRetired: async () => undefined,
      messageQueue: {
        view: async () => ({ messages: [], paused: null }),
        pause: async () => ({}),
      } as never,
    })) as { runtimeError?: string }
    return {
      inspected,
      stored: await readJournal({
        root,
        featureId: '@conversation',
        agentId: conversationId,
      }),
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('a run the person stopped does not report an interruption', async () => {
  const { inspected, stored } = await inspectWith('stopped')
  assert.equal(stored?.status, 'stopped')
  assert.equal(inspected.runtimeError, undefined)
})

test('a run that ended unexpectedly still reports the interruption', async () => {
  const { inspected } = await inspectWith('interrupted')
  assert.match(inspected.runtimeError ?? '', /previous agent run was interrupted/)
})
