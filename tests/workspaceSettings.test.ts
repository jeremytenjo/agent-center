import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  readWorkspaceSettings,
  writeWorkspaceSettings,
} from '../src/core/repositories/workspaceSettings/workspaceSettings'
import { createAgentConversation } from '../src/core/agents/agentConversations/agentConversations'

test('workspace worktree defaults and conversation settings are independent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'workspace-settings-'))
  const feature = join(root, 'feature')
  try {
    assert.equal((await readWorkspaceSettings({ root })).agentWorktrees, false)
    assert.equal(
      (await readWorkspaceSettings({ root: feature, kind: 'feature' })).agentWorktrees,
      true,
    )
    const first = await createAgentConversation({ root, input: { typeId: 'task' } })
    assert.equal(first.agentWorktree, false)
    await writeWorkspaceSettings({ root, agentWorktrees: true })
    const second = await createAgentConversation({ root, input: { typeId: 'task' } })
    assert.equal(second.agentWorktree, true)
    assert.equal((await readWorkspaceSettings({ root })).agentWorktrees, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
