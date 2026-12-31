import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { mutateContent } from '../src/modules/content/core/content/contentIndex/contentIndex'
import { getDatabase } from '../src/core/database/databaseConnection/databaseConnection'
import { publishingAccounts } from '../src/modules/content/core/publishing/publishingAccounts/publishingAccounts'
import { devToAdapter } from '../src/modules/content/core/publishing/publishingAdapters/devTo/devTo'
import { redditAdapter } from '../src/modules/content/core/publishing/publishingAdapters/reddit/reddit'
import { publishingRequest } from '../src/modules/content/core/publishing/publishingRequest/publishingRequest'
import { publishingRequestSchema } from '../src/schemas/publishing.schema'
import { addPostVideo } from './helpers/postVideo'

async function fixture(props: { t: TestContext }) {
  const root = await mkdtemp(join(tmpdir(), 'agent-publish-everywhere-'))
  props.t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  const { project } = await resolveActivityProject({ root })
  const created = await mutateContent({
    project,
    request: {
      action: 'create',
      category: 'posts',
      fields: { title: 'Faster builds', status: 'approved', type: 'article' },
      body: 'Builds are **twice** as fast.\n',
    },
  })
  assert.ok('entry' in created && created.entry)
  await addPostVideo({ project, id: created.entry.id })
  const accounts = publishingAccounts({
    project,
    readCredential: async () => ({ credential: { accessToken: 'mock-token-value' } }),
  })
  // The real adapters connect through a mocked provider; preview and queueing stay offline.
  const respond = async (input: unknown) =>
    String(input).includes('dev.to')
      ? Response.json({ id: 7, username: 'builder' })
      : Response.json({ id: 'abc', name: 'builder' })
  const devTo = await accounts.connect({
    project,
    adapter: devToAdapter({ fetch: respond as typeof fetch }).adapter,
    reference: 'dev',
    ownership: 'personal',
  })
  const reddit = await accounts.connect({
    project,
    adapter: redditAdapter({ fetch: respond as typeof fetch }).adapter,
    reference: 'reddit',
    ownership: 'personal',
  })
  // Global accounts are used only by projects that select them.
  accounts.selectForProject({ id: devTo.account.id })
  accounts.selectForProject({ id: reddit.account.id })
  const selection = (destination: string, accountId: string, options = {}) => ({
    projectId: project.projectId,
    contentId: created.entry!.id,
    destination,
    accountId,
    options,
  })
  return {
    root,
    project,
    selections: [
      selection('dev-to', devTo.account.id, { tags: 'devtools' }),
      selection('reddit', reddit.account.id, { subreddit: 'programming' }),
    ],
  }
}

const jobCount = (props: { root: string; projectId: string }) =>
  getDatabase({ repositoryRoot: props.root })
    .database.prepare(
      'SELECT COUNT(*) AS count FROM publishing_jobs WHERE project_id = ?',
    )
    .get(props.projectId)?.count

test('publishing everywhere checks every destination, confirms once, then queues them all', async (t) => {
  const result = await fixture({ t })
  const previews = await Promise.all(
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
  const request = { operation: 'authorize-all', selections: previews }
  const scope = { root: result.root, projectId: result.project.projectId }

  await assert.rejects(publishingRequest({ root: result.root, request }), /desktop/)

  // One stale preview stops the whole request before anything is queued.
  await assert.rejects(
    publishingRequest({
      root: result.root,
      trusted: true,
      request: {
        ...request,
        selections: [previews[0], { ...previews[1]!, fingerprint: '0'.repeat(64) }],
      },
    }),
    /Reddit: the approved preview changed/,
  )
  assert.equal(jobCount(scope), 0)

  const described = await publishingRequest({
    root: result.root,
    request,
    trusted: true,
    describe: true,
  })
  assert.ok('confirmation' in described && described.confirmation)
  assert.equal(described.confirmation.title, 'Publish now to 2 destinations?')
  assert.match(described.confirmation.detail, /DEV \(dev\.to\)/)
  assert.match(described.confirmation.detail, /Reddit · u\/builder/)
  assert.equal(jobCount(scope), 0)

  const executed = await publishingRequest({ root: result.root, request, trusted: true })
  assert.ok('queued' in executed)
  assert.equal(executed.queued, 2)
  assert.equal(jobCount(scope), 2)
})

test('a destination with a problem blocks the request and names the destination', async (t) => {
  const result = await fixture({ t })
  const withoutSubreddit = { ...result.selections[1]!, options: {} }
  const response = await publishingRequest({
    root: result.root,
    request: { operation: 'preview', selection: withoutSubreddit },
  })
  assert.ok('preview' in response && response.preview)
  await assert.rejects(
    publishingRequest({
      root: result.root,
      trusted: true,
      request: {
        operation: 'authorize-all',
        selections: [
          { selection: withoutSubreddit, fingerprint: response.preview.fingerprint },
        ],
      },
    }),
    /Reddit: Enter the subreddit/,
  )
})

test('one approval covers one entry, and each account appears once', () => {
  const selection = {
    contentId: 'post-one',
    destination: 'x',
    accountId: '00000000-0000-4000-8000-000000000001',
  }
  const fingerprint = 'a'.repeat(64)
  const parse = (selections: unknown[]) =>
    publishingRequestSchema.safeParse({ operation: 'authorize-all', selections }).success
  assert.equal(parse([{ selection, fingerprint }]), true)
  assert.equal(
    parse([
      { selection, fingerprint },
      { selection, fingerprint },
    ]),
    false,
  )
  assert.equal(
    parse([
      { selection, fingerprint },
      {
        selection: {
          ...selection,
          contentId: 'post-two',
          accountId: '00000000-0000-4000-8000-000000000002',
        },
        fingerprint,
      },
    ]),
    false,
  )
  assert.equal(
    parse([{ selection: { ...selection, accountId: undefined }, fingerprint }]),
    false,
  )
})
