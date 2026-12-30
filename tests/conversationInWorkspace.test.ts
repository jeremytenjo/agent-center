import assert from 'node:assert/strict'
import test from 'node:test'

import { conversationInWorkspace } from '../src/pages/AgentCenterPage/utils/conversationInWorkspace/conversationInWorkspace'

const task = (workspace: { workspaceId?: string; workspaceBranch?: string }) => ({
  typeId: 'task',
  title: 'Move mobile search to top right',
  ...workspace,
})

test('a main conversation stays listed after the checkout switches branch', () => {
  assert.equal(
    conversationInWorkspace({
      conversation: task({ workspaceId: 'main', workspaceBranch: 'main' }),
      workspace: { id: 'main', branch: 'mobile-ux-and-player-controls' },
    }),
    true,
  )
})

test('a worktree conversation still needs its branch to match', () => {
  const conversation = task({ workspaceId: 'wt-1', workspaceBranch: 'feature-a' })
  assert.equal(
    conversationInWorkspace({
      conversation,
      workspace: { id: 'wt-1', branch: 'feature-a' },
    }),
    true,
  )
  assert.equal(
    conversationInWorkspace({
      conversation,
      workspace: { id: 'wt-1', branch: 'feature-b' },
    }),
    false,
  )
})

test('a conversation from another workspace is not listed', () => {
  assert.equal(
    conversationInWorkspace({
      conversation: task({ workspaceId: 'wt-1', workspaceBranch: 'main' }),
      workspace: { id: 'main', branch: 'main' },
    }),
    false,
  )
})

test('conversations without a workspace show on main, setup ones everywhere', () => {
  assert.equal(
    conversationInWorkspace({
      conversation: task({}),
      workspace: { id: 'main', branch: null },
    }),
    true,
  )
  assert.equal(
    conversationInWorkspace({
      conversation: task({}),
      workspace: { id: 'wt-1', branch: 'a' },
    }),
    false,
  )
  assert.equal(
    conversationInWorkspace({
      conversation: { typeId: 'task', title: 'Project setup' },
      workspace: { id: 'wt-1', branch: 'a' },
    }),
    true,
  )
})
