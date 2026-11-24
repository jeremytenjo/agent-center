import assert from 'node:assert/strict'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createCodexAccount,
  listCodexAccounts,
} from '../src/core/agents/codexAccounts/codexAccounts'

test('creates isolated accounts that projects can share', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-codex-accounts-'))
  const previousAccounts = process.env.AGENT_CENTER_CODEX_ACCOUNTS
  const previousHome = process.env.CODEX_HOME
  process.env.AGENT_CENTER_CODEX_ACCOUNTS = root
  try {
    const machine = (await listCodexAccounts()).accounts[0]
    assert.equal(machine?.id, 'machine')
    const created = (await createCodexAccount({ name: 'Work account' })).account
    assert.ok(created.home.startsWith(root))
    assert.equal((await stat(created.home)).isDirectory(), true)
    const listed = await listCodexAccounts()
    assert.deepEqual(
      listed.accounts.map((account) => account.name),
      ['This Mac', 'Work account'],
    )
  } finally {
    if (previousAccounts === undefined) delete process.env.AGENT_CENTER_CODEX_ACCOUNTS
    else process.env.AGENT_CENTER_CODEX_ACCOUNTS = previousAccounts
    if (previousHome === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = previousHome
    await rm(root, { recursive: true, force: true })
  }
})

test('project account selection stays on each model connection without changing process environment', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-codex-projects-'))
  const previousAccounts = process.env.AGENT_CENTER_CODEX_ACCOUNTS
  const previousHome = process.env.CODEX_HOME
  const previousSettings = process.env.AGENT_CENTER_SETTINGS_ROOT
  process.env.AGENT_CENTER_CODEX_ACCOUNTS = join(root, 'accounts')
  delete process.env.AGENT_CENTER_SETTINGS_ROOT
  try {
    const { setCodexAccountId, resolveAgentModelConfig, createAgentModelConnection } =
      await import('../src/core/agents/agentModelSettings/agentModelSettings')
    const first = (await createCodexAccount({ name: 'First' })).account
    const second = (await createCodexAccount({ name: 'Second' })).account
    const firstRoot = join(root, 'first')
    const secondRoot = join(root, 'second')
    await setCodexAccountId({ root: firstRoot, accountId: first.id })
    await setCodexAccountId({ root: secondRoot, accountId: second.id })
    const firstModel = await resolveAgentModelConfig({ root: firstRoot, id: undefined })
    const secondModel = await resolveAgentModelConfig({ root: secondRoot, id: undefined })
    assert.equal(
      createAgentModelConnection({ model: firstModel }).env.CODEX_HOME,
      first.home,
    )
    assert.equal(
      createAgentModelConnection({ model: secondModel }).env.CODEX_HOME,
      second.home,
    )
    assert.equal(process.env.CODEX_HOME, previousHome)
    assert.notEqual(
      createAgentModelConnection({ model: firstModel }).signature,
      createAgentModelConnection({ model: secondModel }).signature,
    )
  } finally {
    if (previousAccounts === undefined) delete process.env.AGENT_CENTER_CODEX_ACCOUNTS
    else process.env.AGENT_CENTER_CODEX_ACCOUNTS = previousAccounts
    if (previousSettings === undefined) delete process.env.AGENT_CENTER_SETTINGS_ROOT
    else process.env.AGENT_CENTER_SETTINGS_ROOT = previousSettings
    await rm(root, { recursive: true, force: true })
  }
})
