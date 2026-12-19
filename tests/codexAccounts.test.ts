import assert from 'node:assert/strict'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test from 'node:test'

import {
  createCodexAccount,
  listCodexAccounts,
  resolveCodexAccount,
} from '../src/core/agents/codexAccounts/codexAccounts'
import { accountStoreDirectory } from '../src/core/agents/accountStore/accountStoreDirectory'

test('gives each project its own Codex account and shares only on selection', async () => {
  const accountsRoot = await mkdtemp(join(tmpdir(), 'agent-center-codex-accounts-'))
  const firstRoot = await mkdtemp(join(tmpdir(), 'agent-center-codex-first-'))
  const secondRoot = await mkdtemp(join(tmpdir(), 'agent-center-codex-second-'))
  const previousAccounts = process.env.AGENT_CENTER_CODEX_ACCOUNTS
  process.env.AGENT_CENTER_CODEX_ACCOUNTS = accountsRoot
  try {
    const first = (await listCodexAccounts({ root: firstRoot })).accounts
    assert.equal(first.length, 1)
    assert.equal(first[0]?.owned, true)
    assert.equal(first[0]?.name, basename(firstRoot))
    assert.notEqual(first[0]?.id, 'machine')
    assert.ok(first[0]?.home.startsWith(accountsRoot))
    assert.equal((await stat(first[0]!.home)).isDirectory(), true)

    const work = (await createCodexAccount({ root: firstRoot, name: 'Work account' }))
      .account
    assert.equal(work.owned, true)

    const second = (await listCodexAccounts({ root: secondRoot })).accounts
    assert.equal(second[0]?.owned, true)
    assert.equal(second[0]?.name, basename(secondRoot))
    const shared = second.find((account) => account.id === work.id)
    assert.ok(shared)
    assert.equal(shared.owned, false)
    assert.equal(shared.projectName, basename(firstRoot))

    const fallback = await resolveCodexAccount({ root: secondRoot, accountId: null })
    assert.equal(fallback.id, second[0]?.id)
    const chosen = await resolveCodexAccount({ root: secondRoot, accountId: work.id })
    assert.equal(chosen.id, work.id)
    assert.equal(chosen.owned, false)
  } finally {
    if (previousAccounts === undefined) delete process.env.AGENT_CENTER_CODEX_ACCOUNTS
    else process.env.AGENT_CENTER_CODEX_ACCOUNTS = previousAccounts
    await rm(accountsRoot, { recursive: true, force: true })
    await rm(firstRoot, { recursive: true, force: true })
    await rm(secondRoot, { recursive: true, force: true })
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
    const firstRoot = join(root, 'first')
    const secondRoot = join(root, 'second')
    const first = (await createCodexAccount({ root: firstRoot, name: 'First' })).account
    const second = (await createCodexAccount({ root: secondRoot, name: 'Second' }))
      .account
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

test('hides accounts whose project folder no longer exists', async () => {
  const accountsRoot = await mkdtemp(join(tmpdir(), 'agent-center-codex-accounts-'))
  const liveRoot = await mkdtemp(join(tmpdir(), 'agent-center-codex-live-'))
  const goneRoot = await mkdtemp(join(tmpdir(), 'agent-center-codex-gone-'))
  const previousAccounts = process.env.AGENT_CENTER_CODEX_ACCOUNTS
  process.env.AGENT_CENTER_CODEX_ACCOUNTS = accountsRoot
  try {
    const gone = (await listCodexAccounts({ root: goneRoot })).accounts[0]!
    const shared = (await createCodexAccount({ root: liveRoot, name: 'Shared' })).account
    await rm(goneRoot, { recursive: true, force: true })

    const ids = (await listCodexAccounts({ root: liveRoot })).accounts.map(
      (account) => account.id,
    )
    assert.ok(ids.includes(shared.id))
    assert.ok(!ids.includes(gone.id))
    // Hidden, not deleted: an existing selection still resolves.
    const chosen = await resolveCodexAccount({ root: liveRoot, accountId: gone.id })
    assert.equal(chosen.id, gone.id)
  } finally {
    if (previousAccounts === undefined) delete process.env.AGENT_CENTER_CODEX_ACCOUNTS
    else process.env.AGENT_CENTER_CODEX_ACCOUNTS = previousAccounts
    await rm(accountsRoot, { recursive: true, force: true })
    await rm(liveRoot, { recursive: true, force: true })
  }
})

test('a test process never falls back to the real account stores', () => {
  for (const [variable, name] of [
    ['AGENT_CENTER_CODEX_ACCOUNTS', 'codex-accounts'],
    ['AGENT_CENTER_CLAUDE_ACCOUNTS', 'claude-accounts'],
  ] as const) {
    assert.throws(
      () => accountStoreDirectory({ variable, name, env: { AGENT_CENTER_TEST: '1' } }),
      new RegExp(`${variable} must be set in tests`),
    )
    assert.equal(
      accountStoreDirectory({
        variable,
        name,
        env: { AGENT_CENTER_TEST: '1', [variable]: '/tmp/isolated' },
      }),
      '/tmp/isolated',
    )
    assert.equal(
      accountStoreDirectory({ variable, name, env: {} }),
      join(homedir(), '.agent-center', name),
    )
  }
})
