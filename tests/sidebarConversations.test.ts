import assert from 'node:assert/strict'
import test from 'node:test'

import {
  agentConversationTimestamp,
  featureConversationTimestamp,
  agentTypeFilterOptions,
  sortSidebarConversations,
  splitPinnedConversations,
  type SidebarConversationEntry,
} from '../src/modules/conversations/lib/sidebarConversations/sidebarConversations'

test('feature timestamp uses the newest feature or agent activity', () => {
  assert.equal(
    featureConversationTimestamp({
      updatedAt: '2026-11-13T10:00:00.000Z',
      agents: [
        { lastActivityAt: '2026-11-13T12:00:00.000Z' },
        { lastActivityAt: undefined },
      ],
    }),
    '2026-11-13T12:00:00.000Z',
  )
  assert.equal(
    featureConversationTimestamp({ updatedAt: '2026-11-13T10:00:00.000Z', agents: [] }),
    '2026-11-13T10:00:00.000Z',
  )
})

test('agent timestamp falls back through last activity, update, and creation', () => {
  assert.equal(
    agentConversationTimestamp({
      lastActivityAt: '2026-11-13T12:00:00.000Z',
      updatedAt: '2026-11-13T11:00:00.000Z',
      createdAt: '2026-11-13T09:00:00.000Z',
    }),
    '2026-11-13T12:00:00.000Z',
  )
  assert.equal(
    agentConversationTimestamp({
      updatedAt: '2026-11-13T11:00:00.000Z',
      createdAt: '2026-11-13T09:00:00.000Z',
    }),
    '2026-11-13T11:00:00.000Z',
  )
  assert.equal(
    agentConversationTimestamp({ createdAt: '2026-11-13T09:00:00.000Z' }),
    '2026-11-13T09:00:00.000Z',
  )
})

test('mixed feature and agent conversations are ordered by last activity, newest first', () => {
  const entries: Array<SidebarConversationEntry<string, string>> = [
    {
      kind: 'feature',
      key: 'feature:older',
      timestamp: '2026-11-13T09:00:00.000Z',
      pinned: false,
      feature: 'older',
    },
    {
      kind: 'agent',
      key: 'agent:newest',
      timestamp: '2026-11-13T13:00:00.000Z',
      pinned: false,
      conversation: 'newest',
    },
    {
      kind: 'feature',
      key: 'feature:middle',
      timestamp: '2026-11-13T11:00:00.000Z',
      pinned: false,
      feature: 'middle',
    },
    {
      kind: 'agent',
      key: 'agent:old',
      timestamp: '2026-11-13T08:00:00.000Z',
      pinned: false,
      conversation: 'old',
    },
  ]
  assert.deepEqual(
    sortSidebarConversations(entries).map((entry) => entry.key),
    ['agent:newest', 'feature:middle', 'feature:older', 'agent:old'],
  )
})

test('a pinned feature stays above the recency order', () => {
  const entries: Array<SidebarConversationEntry<string, string>> = [
    {
      kind: 'feature',
      key: 'feature:pinned',
      timestamp: '2026-11-13T08:00:00.000Z',
      pinned: true,
      feature: 'pinned',
    },
    {
      kind: 'agent',
      key: 'agent:recent',
      timestamp: '2026-11-13T13:00:00.000Z',
      pinned: false,
      conversation: 'recent',
    },
    {
      kind: 'feature',
      key: 'feature:recent',
      timestamp: '2026-11-13T12:00:00.000Z',
      pinned: false,
      feature: 'recent',
    },
  ]
  assert.deepEqual(
    sortSidebarConversations(entries).map((entry) => entry.key),
    ['feature:pinned', 'agent:recent', 'feature:recent'],
  )
})

test('a pinned agent conversation also stays above the recency order', () => {
  const entries: Array<SidebarConversationEntry<string, string>> = [
    {
      kind: 'feature',
      key: 'feature:recent',
      timestamp: '2026-11-13T13:00:00.000Z',
      pinned: false,
      feature: 'recent',
    },
    {
      kind: 'agent',
      key: 'agent:pinned',
      timestamp: '2026-11-13T08:00:00.000Z',
      pinned: true,
      conversation: 'pinned',
    },
  ]
  assert.deepEqual(
    sortSidebarConversations(entries).map((entry) => entry.key),
    ['agent:pinned', 'feature:recent'],
  )
})

test('equal timestamps keep a stable key order and the input is not mutated', () => {
  const entries: Array<SidebarConversationEntry<string, string>> = [
    {
      kind: 'agent',
      key: 'agent:b',
      timestamp: '2026-11-13T10:00:00.000Z',
      pinned: false,
      conversation: 'b',
    },
    {
      kind: 'feature',
      key: 'feature:a',
      timestamp: '2026-11-13T10:00:00.000Z',
      pinned: false,
      feature: 'a',
    },
    {
      kind: 'agent',
      key: 'agent:a',
      timestamp: '2026-11-13T10:00:00.000Z',
      pinned: false,
      conversation: 'a',
    },
  ]
  assert.deepEqual(
    sortSidebarConversations(entries).map((entry) => entry.key),
    ['agent:a', 'agent:b', 'feature:a'],
  )
  assert.deepEqual(
    entries.map((entry) => entry.key),
    ['agent:b', 'feature:a', 'agent:a'],
  )
})

test('agent type filter options list each type once, sorted by label', () => {
  assert.deepEqual(
    agentTypeFilterOptions([
      { typeId: 'task', typeName: 'Task' },
      { typeId: 'feature-agent', typeName: 'Feature Agent' },
      { typeId: 'task', typeName: 'Task' },
      { typeId: 'content-agent', typeName: 'Content Agent' },
    ]),
    [
      { id: 'content-agent', label: 'Content Agent' },
      { id: 'feature-agent', label: 'Feature Agent' },
      { id: 'task', label: 'Task' },
    ],
  )
})

test('pinned rows split out of the list in their existing order', () => {
  const entries = [
    { key: 'a', pinned: true },
    { key: 'b', pinned: false },
    { key: 'c', pinned: true },
    { key: 'd', pinned: false },
  ]
  const { pinned, rest } = splitPinnedConversations(entries, (entry) => entry.pinned)
  assert.deepEqual(
    pinned.map((entry) => entry.key),
    ['a', 'c'],
  )
  assert.deepEqual(
    rest.map((entry) => entry.key),
    ['b', 'd'],
  )
})
