import assert from 'node:assert/strict'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  applyCodexAccountEnv,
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

    await applyCodexAccountEnv({ accountId: created.id })
    assert.equal(process.env.CODEX_HOME, created.home)
    await applyCodexAccountEnv({ accountId: machine?.id })
    assert.equal(process.env.CODEX_HOME, machine?.home)
  } finally {
    if (previousAccounts === undefined) delete process.env.AGENT_CENTER_CODEX_ACCOUNTS
    else process.env.AGENT_CENTER_CODEX_ACCOUNTS = previousAccounts
    if (previousHome === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = previousHome
    await rm(root, { recursive: true, force: true })
  }
})
