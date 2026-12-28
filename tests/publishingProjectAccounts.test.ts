import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { publishingAccounts } from '../src/modules/content/core/publishing/publishingAccounts/publishingAccounts'

async function project(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'agent-publishing-accounts-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  return (await resolveActivityProject({ root })).project
}

const site = (path: string) => ({
  path,
  siteUrl: 'https://' + path.split('/').pop() + '.example.com',
  collections: [],
})

test('a global account is used only by the projects that select it', async (t) => {
  const first = await project(t)
  const second = await project(t)
  const inFirst = publishingAccounts({ project: first })
  const inSecond = publishingAccounts({ project: second })
  const { account } = inFirst.connectBrowser({
    destination: 'x',
    username: 'ada-global',
    ownership: 'personal',
  })
  const ids = (accounts: { id: string }[]) => accounts.map((item) => item.id)

  // Never selected by default: no project can use it, app settings list it.
  assert.ok(!ids(inFirst.list().accounts).includes(account.id))
  assert.ok(!ids(inSecond.list().accounts).includes(account.id))
  assert.throws(() => inFirst.find({ id: account.id, active: true }), /unavailable/)
  assert.ok(ids(inFirst.list({ anyPersonal: true }).accounts).includes(account.id))

  assert.deepEqual(inFirst.selectForProject({ id: account.id }), {
    selectedForProject: true,
  })
  assert.ok(ids(inFirst.list().accounts).includes(account.id))
  assert.ok(!ids(inSecond.list().accounts).includes(account.id))

  // Removing it in the project deselects it there and keeps it connected.
  assert.deepEqual(inFirst.removeFromProject({ id: account.id }), {
    removedFromProject: true,
  })
  assert.ok(!ids(inFirst.list().accounts).includes(account.id))
  assert.equal(
    inSecond.find({ id: account.id, active: true, anyPersonal: true }).account.connected,
    true,
  )
  // App settings can still disconnect it globally.
  assert.deepEqual(inFirst.disconnect({ id: account.id }), { disconnected: true })
  assert.equal(
    inSecond.find({ id: account.id, anyPersonal: true }).account.connected,
    false,
  )
})

test('only global accounts can be selected for a project', async (t) => {
  const first = await project(t)
  const inFirst = publishingAccounts({ project: first })
  const own = inFirst.connectBrowser({
    destination: 'x',
    username: 'ada-own',
    ownership: 'project',
  }).account
  assert.throws(() => inFirst.selectForProject({ id: own.id }), /global account/)
  const ownPortfolio = inFirst.connectPortfolio({
    site: site('/sites/own-only'),
    ownership: 'project',
  }).account
  assert.throws(() => inFirst.selectForProject({ id: ownPortfolio.id }), /global account/)
})

test('a project can use the global portfolio again after unlinking it', async (t) => {
  const first = await project(t)
  const second = await project(t)
  const inFirst = publishingAccounts({ project: first })
  const inSecond = publishingAccounts({ project: second })
  const portfolios = (
    accounts: { destination: string; connected: boolean; id: string }[],
  ) =>
    accounts
      .filter((item) => item.destination === 'portfolio' && item.connected)
      .map((item) => item.id)
  const global = inSecond.connectPortfolio({ site: site('/sites/global-again') }).account

  inFirst.removeFromProject({ id: global.id })
  assert.deepEqual(portfolios(inFirst.list().accounts), [])
  assert.deepEqual(inFirst.selectForProject({ id: global.id }), {
    selectedForProject: true,
  })
  assert.deepEqual(portfolios(inFirst.list().accounts), [global.id])
  assert.deepEqual(portfolios(inSecond.list().accounts), [global.id])
})

test('removing a project account from its project disconnects it', async (t) => {
  const first = await project(t)
  const inFirst = publishingAccounts({ project: first })
  const { account } = inFirst.connectBrowser({
    destination: 'x',
    username: 'ada-project',
    ownership: 'project',
  })
  assert.deepEqual(inFirst.removeFromProject({ id: account.id }), { disconnected: true })
  assert.equal(inFirst.find({ id: account.id }).account.connected, false)
})

test('a project portfolio replaces the global one in that project only', async (t) => {
  const first = await project(t)
  const second = await project(t)
  const inFirst = publishingAccounts({ project: first })
  const inSecond = publishingAccounts({ project: second })
  const portfolios = (
    accounts: { destination: string; connected: boolean; id: string }[],
  ) =>
    accounts
      .filter((item) => item.destination === 'portfolio' && item.connected)
      .map((item) => item.id)
  const global = inSecond.connectPortfolio({ site: site('/sites/global') }).account
  const own = inFirst.connectPortfolio({
    site: site('/sites/first'),
    ownership: 'project',
  }).account
  assert.equal(own.projectId, first.projectId)

  // The first project sees only its own; the global one stays everywhere else.
  assert.deepEqual(portfolios(inFirst.list().accounts), [own.id])
  assert.deepEqual(portfolios(inSecond.list().accounts), [global.id])
  assert.ok(portfolios(inFirst.list({ anyPersonal: true }).accounts).includes(global.id))

  // Linking another project folder replaces only the project's portfolio.
  const replaced = inFirst.connectPortfolio({
    site: site('/sites/first-new'),
    ownership: 'project',
  }).account
  assert.deepEqual(portfolios(inFirst.list().accounts), [replaced.id])
  assert.equal(inSecond.find({ id: global.id }).account.connected, true)

  // Unlinking the project's own brings the global one back there.
  inFirst.removeFromProject({ id: replaced.id })
  assert.deepEqual(portfolios(inFirst.list().accounts), [global.id])
  // Unlinking the global one in a project hides it there only.
  inFirst.removeFromProject({ id: global.id })
  assert.deepEqual(portfolios(inFirst.list().accounts), [])
  assert.deepEqual(portfolios(inSecond.list().accounts), [global.id])
})
