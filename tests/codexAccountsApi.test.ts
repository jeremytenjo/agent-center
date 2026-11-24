import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test from 'node:test'
import { createServer } from 'vite'

import { agentCenterApiPlugin } from '../src/server/agentCenterApi'
import { createTempRepository } from './helpers/fixtures'

test('lists, creates, and selects Codex accounts through the API', async () => {
  const fixture = await createTempRepository()
  const accounts = await mkdtemp(join(tmpdir(), 'agent-center-codex-api-'))
  const previousAccounts = process.env.AGENT_CENTER_CODEX_ACCOUNTS
  const previousHome = process.env.CODEX_HOME
  process.env.AGENT_CENTER_CODEX_ACCOUNTS = accounts
  const server = await createServer({
    configFile: false,
    root: fixture.root,
    plugins: [agentCenterApiPlugin({ root: fixture.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  try {
    await server.listen()
    const address = server.httpServer!.address()
    assert.ok(address && typeof address !== 'string')
    const base = `http://127.0.0.1:${address.port}`

    const initial = (await (await fetch(`${base}/api/codex-accounts`)).json()) as {
      accounts: { id: string; name: string; owned: boolean }[]
      selectedId: string
    }
    assert.equal(initial.accounts[0]?.owned, true)
    assert.equal(initial.accounts[0]?.name, basename(fixture.root))
    assert.notEqual(initial.accounts[0]?.id, 'machine')
    assert.equal(initial.selectedId, initial.accounts[0]?.id)

    const createdResponse = await fetch(`${base}/api/codex-accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Shared work' }),
    })
    assert.equal(createdResponse.status, 201)
    const created = (await createdResponse.json()) as {
      account: { id: string; name: string; home: string; owned: boolean }
    }
    assert.equal(created.account.name, 'Shared work')
    assert.equal(created.account.owned, true)

    const selectedResponse = await fetch(`${base}/api/codex-accounts/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: created.account.id }),
    })
    assert.equal(selectedResponse.status, 200)
    const selected = (await selectedResponse.json()) as {
      settings: { codexAccountId: string | null }
    }
    assert.equal(selected.settings.codexAccountId, created.account.id)

    const after = (await (await fetch(`${base}/api/codex-accounts`)).json()) as {
      accounts: { id: string; name: string }[]
      selectedId: string
    }
    assert.equal(after.selectedId, created.account.id)
    assert.ok(after.accounts.some((account) => account.id === created.account.id))
  } finally {
    await server.close()
    if (previousAccounts === undefined) delete process.env.AGENT_CENTER_CODEX_ACCOUNTS
    else process.env.AGENT_CENTER_CODEX_ACCOUNTS = previousAccounts
    if (previousHome === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = previousHome
    await rm(accounts, { recursive: true, force: true })
    await fixture.cleanup()
  }
})
