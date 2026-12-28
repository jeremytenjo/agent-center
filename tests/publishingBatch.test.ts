import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { getDatabase } from '../src/core/database/databaseConnection/databaseConnection'
import { mutateContent } from '../src/modules/content/core/content/contentIndex/contentIndex'
import { publishingAccounts } from '../src/modules/content/core/publishing/publishingAccounts/publishingAccounts'
import { devToAdapter } from '../src/modules/content/core/publishing/publishingAdapters/devTo/devTo'
import { publishingRequest } from '../src/modules/content/core/publishing/publishingRequest/publishingRequest'
import { publishingRequestSchema } from '../src/schemas/publishing.schema'

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()

async function fixture(props: { t: TestContext }) {
  const root = await mkdtemp(join(tmpdir(), 'agent-publishing-batch-'))
  props.t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  const { project } = await resolveActivityProject({ root })
  const create = async (title: string) => {
    const created = await mutateContent({
      project,
      request: {
        action: 'create',
        category: 'posts',
        fields: { title, status: 'approved', type: 'article' },
        body: title + ' shipped.\n',
      },
    })
    assert.ok('entry' in created && created.entry)
    return created.entry.id
  }
  const posts = [await create('Faster builds'), await create('Quieter alerts')]
  const accounts = publishingAccounts({
    project,
    readCredential: async () => ({ credential: { accessToken: 'mock-token-value' } }),
  })
  const respond = async () => Response.json({ id: 7, username: 'builder' })
  const { account } = await accounts.connect({
    project,
    adapter: devToAdapter({ fetch: respond as typeof fetch }).adapter,
    reference: 'dev',
    ownership: 'personal',
  })
  // Global accounts are used only by projects that select them.
  accounts.selectForProject({ id: account.id })
  const selection = (contentId: string, days: number) => ({
    projectId: project.projectId,
    contentId,
    destination: 'dev-to',
    accountId: account.id,
    options: { tags: 'devtools' },
    scheduledAt: inDays(days),
    timeZone: 'UTC',
  })
  return {
    root,
    project,
    posts,
    selections: [selection(posts[0]!, 3), selection(posts[1]!, 1)],
  }
}

const jobCount = (props: { root: string; projectId: string }) =>
  getDatabase({ repositoryRoot: props.root })
    .database.prepare(
      'SELECT COUNT(*) AS count FROM publishing_jobs WHERE project_id = ?',
    )
    .get(props.projectId)?.count

const writePlan = async (props: { root: string; plan: unknown }) => {
  await mkdir(join(props.root, '.agent-center'), { recursive: true })
  await writeFile(
    join(props.root, '.agent-center', 'publishing-plan.json'),
    typeof props.plan === 'string' ? props.plan : JSON.stringify(props.plan),
  )
}

test('a batch checks every post, confirms once listing each send, then schedules them all', async (t) => {
  const result = await fixture({ t })
  const approved = await Promise.all(
    result.selections.map(async (selection) => {
      const response = await publishingRequest({
        root: result.root,
        request: { operation: 'preview', selection },
      })
      assert.ok('preview' in response && response.preview)
      assert.deepEqual(response.preview.errors, [])
      return { selection, fingerprint: response.preview.fingerprint }
    }),
  )
  const request = { operation: 'authorize-batch', selections: approved }
  const scope = { root: result.root, projectId: result.project.projectId }
  await writePlan({
    root: result.root,
    plan: {
      schemaVersion: 1,
      items: [
        ...result.selections.map((selection) => ({
          contentId: selection.contentId,
          destination: 'dev-to',
          scheduledAt: selection.scheduledAt,
        })),
        { contentId: result.posts[0], destination: 'x', scheduledAt: inDays(5) },
      ],
    },
  })

  // Agents and the browser cannot authorize; only the desktop host can.
  await assert.rejects(publishingRequest({ root: result.root, request }), /desktop/)

  await assert.rejects(
    publishingRequest({
      root: result.root,
      trusted: true,
      request: {
        ...request,
        selections: [approved[0], { ...approved[1]!, fingerprint: '0'.repeat(64) }],
      },
    }),
    /Quieter alerts on DEV \(dev\.to\): the approved preview changed/,
  )
  assert.equal(jobCount(scope), 0)

  const described = await publishingRequest({
    root: result.root,
    request,
    trusted: true,
    describe: true,
  })
  assert.ok('confirmation' in described && described.confirmation)
  assert.equal(described.confirmation.title, 'Schedule 2 posts?')
  const lines = described.confirmation.detail
    .split('\n')
    .filter((line) => line.startsWith('•'))
  // Listed in the order they will send.
  assert.match(lines[0]!, /Quieter alerts$/)
  assert.match(lines[1]!, /Faster builds$/)
  assert.equal(jobCount(scope), 0)

  const executed = await publishingRequest({ root: result.root, request, trusted: true })
  assert.ok('queued' in executed)
  assert.equal(executed.queued, 2)
  assert.equal(jobCount(scope), 2)

  // The scheduled sends leave the plan; the unscheduled one stays for review.
  const plan = await publishingRequest({
    root: result.root,
    request: { operation: 'plan' },
  })
  assert.ok('plan' in plan)
  assert.deepEqual(
    plan.plan.items.map((item) => item.destination),
    ['x'],
  )
})

test('the plan reads as empty when missing, reports a broken file, and can be discarded', async (t) => {
  const result = await fixture({ t })
  const read = async () => {
    const response = await publishingRequest({
      root: result.root,
      request: { operation: 'plan' },
    })
    assert.ok('plan' in response)
    return response
  }
  assert.deepEqual((await read()).plan.items, [])

  await writePlan({ root: result.root, plan: '{ not json' })
  assert.match((await read()).problem ?? '', /not valid JSON/)

  await writePlan({
    root: result.root,
    plan: {
      schemaVersion: 1,
      items: [{ contentId: result.posts[0], destination: 'dev-to' }],
    },
  })
  assert.match((await read()).problem ?? '', /scheduledAt/)

  await publishingRequest({ root: result.root, request: { operation: 'discard-plan' } })
  await assert.rejects(
    readFile(join(result.root, '.agent-center', 'publishing-plan.json')),
    /ENOENT/,
  )
})

test('a batch needs a time for every send and each post once per account', () => {
  const selection = {
    contentId: 'post-one',
    destination: 'x',
    accountId: '00000000-0000-4000-8000-000000000001',
    scheduledAt: '2027-01-04T09:00:00.000Z',
  }
  const fingerprint = 'a'.repeat(64)
  const parse = (selections: unknown[]) =>
    publishingRequestSchema.safeParse({ operation: 'authorize-batch', selections })
      .success
  assert.equal(
    parse([
      { selection, fingerprint },
      { selection: { ...selection, contentId: 'post-two' }, fingerprint },
    ]),
    true,
  )
  assert.equal(
    parse([
      { selection, fingerprint },
      { selection, fingerprint },
    ]),
    false,
  )
  assert.equal(
    parse([{ selection: { ...selection, scheduledAt: undefined }, fingerprint }]),
    false,
  )
  assert.equal(
    parse([{ selection: { ...selection, accountId: undefined }, fingerprint }]),
    false,
  )
})
