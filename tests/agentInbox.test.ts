import assert from 'node:assert/strict'
import test from 'node:test'

import {
  clearAgentDraft,
  readAgentDraft,
  writeAgentDraft,
} from '../src/modules/conversations/lib/agentDrafts/agentDrafts'
import { createFeatureAgent } from '../src/core/agents/featureAgents/featureAgents'
import {
  markFeatureAgentRead,
  markFeatureAgentUnread,
  noteFeatureAgentActivity,
  setFeatureAgentArchived,
  setFeatureAgentPinned,
} from '../src/core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { readFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { searchMatchIndex } from '../src/utils/lib/searchText/searchText'

import { createTempRepository } from './helpers/fixtures'

test('tracks agent activity, unread state, pins, completion, and searchable messages', async () => {
  const fixture = await createTempRepository()
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Inbox agent', modelId: 'gpt-6.1-terra' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Inbox agent')
    assert.ok(agent)

    const working = await noteFeatureAgentActivity({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
      role: 'user',
      text: 'Plan the notification inbox',
      searchText: true,
    })
    const workingAgent = working.agents.find((candidate) => candidate.id === agent.id)
    assert.ok(workingAgent?.workingSince)
    assert.ok(workingAgent?.lastActivityAt)
    assert.equal(workingAgent?.lastAgentActivityAt, undefined)

    const done = await noteFeatureAgentActivity({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
      role: 'agent',
      text: 'The inbox is ready.',
    })
    const doneAgent = done.agents.find((candidate) => candidate.id === agent.id)
    assert.equal(doneAgent?.workingSince, undefined)
    assert.ok(doneAgent?.lastAgentActivityAt)

    const stateAfterActivity = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    const stored = stateAfterActivity.state.featureAgents?.find(
      (candidate) => candidate.id === agent.id,
    )
    assert.ok(
      stored?.searchMessages?.some(
        (message) => searchMatchIndex(message.text, 'notification') >= 0,
      ),
    )

    const read = await markFeatureAgentRead({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    const readAgent = read.agents.find((candidate) => candidate.id === agent.id)
    assert.ok(readAgent?.lastReadAt)
    const unread = await markFeatureAgentUnread({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    const unreadAgent = unread.agents.find((candidate) => candidate.id === agent.id)
    assert.equal(unreadAgent?.lastReadAt, undefined)
    assert.equal(
      Boolean(unreadAgent?.lastAgentActivityAt) && !unreadAgent?.lastReadAt,
      true,
    )

    const pinned = await setFeatureAgentPinned({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
      pinned: true,
    })
    assert.ok(pinned.agents.find((candidate) => candidate.id === agent.id)?.pinnedAt)
    const unpinned = await setFeatureAgentPinned({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
      pinned: false,
    })
    assert.equal(
      unpinned.agents.find((candidate) => candidate.id === agent.id)?.pinnedAt,
      undefined,
    )

    const archived = await setFeatureAgentArchived({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
      archived: true,
    })
    assert.ok(archived.agents.find((candidate) => candidate.id === agent.id)?.archivedAt)
    const reopened = await setFeatureAgentArchived({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
      archived: false,
    })
    assert.equal(
      reopened.agents.find((candidate) => candidate.id === agent.id)?.archivedAt,
      undefined,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('persists composer drafts per feature and agent', () => {
  const storage = new Map<string, string>()
  const fakeWindow = {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value)
      },
      removeItem: (key: string) => {
        storage.delete(key)
      },
    },
    dispatchEvent: () => true,
  }
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true })
  try {
    assert.equal(readAgentDraft('feature-a', 'agent-1'), '')
    writeAgentDraft('feature-a', 'agent-1', 'unfinished message')
    assert.equal(readAgentDraft('feature-a', 'agent-1'), 'unfinished message')
    assert.equal(readAgentDraft('feature-a', 'agent-2'), '')
    writeAgentDraft('feature-a', 'agent-1', '   ')
    assert.equal(readAgentDraft('feature-a', 'agent-1'), '')
    writeAgentDraft('feature-a', 'agent-1', 'again')
    clearAgentDraft('feature-a', 'agent-1')
    assert.equal(readAgentDraft('feature-a', 'agent-1'), '')
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else delete (globalThis as { window?: unknown }).window
  }
})
