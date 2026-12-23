import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'
import { PublishingInspector } from '../../src/modules/content/ui/ContentStudio/Publishing/PublishingInspector'
import { PostPublishingJobs } from '../../src/modules/content/ui/ContentStudio/Publishing/PostPublishingJobs'
import { contentMetadataSchema } from '../../src/schemas/content.schema'

const projectId = 'project-one'
const generatedAt = '2026-12-05T10:00:00.000Z'
const entry = {
  path: 'content/posts/launch',
  category: 'posts' as const,
  metadata: contentMetadataSchema.parse({
    id: 'launch',
    title: 'Release preview',
    type: 'short-post',
    status: 'approved',
    schemaVersion: 1,
    createdAt: generatedAt,
    updatedAt: generatedAt,
  }),
  body: 'We released the approved build.',
  token: 'entry-token',
  diagnostics: [],
  media: [],
}
const preview = {
  account: undefined,
  fingerprint: 'f'.repeat(64),
  entryToken: entry.token,
  warnings: ['Review the release evidence before posting.'],
  errors: [],
  payload: {
    title: entry.metadata.title,
    revision: 'a'.repeat(64),
    text: [entry.body],
    media: [],
    destination: 'x',
    options: {},
  },
}
const catalog = {
  currentProjectId: projectId,
  projects: [{ projectId, name: 'Project one' }],
  accounts: [],
  destinations: [
    {
      id: 'x',
      label: 'X',
      api: true,
      capabilities: ['text', 'threads'],
      manualUrl: 'https://x.com/compose/post',
    },
  ],
  jobs: [
    {
      id: 'job-one',
      projectId,
      featureId: 'fixture-feature',
      contentId: 'launch',
      destination: 'x',
      accountId: null,
      title: 'Release preview',
      createdAt: Date.parse(generatedAt),
      dueAt: Date.parse(generatedAt),
      status: 'reconcile',
      attempts: 1,
      parts: [],
      diagnostic: 'Provider outcome is uncertain.',
      fingerprint: 'f'.repeat(64),
    },
  ],
}

afterEach(() => vi.unstubAllGlobals())

test('manual preview and confirmation preserve the approved payload', async () => {
  const confirmPublishing = vi.fn(async () => ({ job: { status: 'recording' } }))
  vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
  mockApi(async ({ url, init: request }) => {
    if (url !== '/api/content/publishing') return
    const body = JSON.parse(String(request?.body))
    if (body.operation === 'preview') return Response.json({ preview })
    if (body.operation === 'catalog') return Response.json(catalog)
  })
  const mount = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <PublishingInspector
        entry={entry}
        reference={{ projectId, id: 'launch' }}
        disabled={false}
        onRecorded={() => {}}
      />
    </SWRConfig>,
  )
  // Publishing everywhere is the default; this flow posts to one destination.
  await mount.getByRole('tab', { name: 'One Destination' }).click()
  await mount.getByRole('button', { name: 'Prepare preview' }).click()
  await expect.element(mount.getByText(entry.body)).toBeVisible()
  await expect.element(mount.getByText(preview.warnings[0])).toBeVisible()
  await expect
    .element(mount.getByRole('link', { name: 'Open X' }))
    .toHaveAttribute('href', 'https://x.com/compose/post')
  expect(confirmPublishing).not.toHaveBeenCalled()
  await mount
    .getByRole('textbox', { name: 'Published URL' })
    .fill('https://x.com/i/web/status/42')
  await mount.getByRole('button', { name: 'Confirm manual publication' }).click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing).toHaveBeenCalledWith(
    expect.objectContaining({
      operation: 'record',
      fingerprint: preview.fingerprint,
      selection: expect.objectContaining({
        projectId,
        contentId: 'launch',
        destination: 'x',
        accountId: undefined,
      }),
      evidence: expect.objectContaining({ url: 'https://x.com/i/web/status/42' }),
    }),
  )
})

test('a post shows its own publishing jobs and their reconciliation details', async () => {
  const requests: unknown[] = []
  mockApi(async ({ url, init: request }) => {
    if (url !== '/api/content/publishing') return
    const body = JSON.parse(String(request?.body))
    requests.push(body)
    if (body.operation === 'details')
      return Response.json({ job: { ...catalog.jobs[0], payload: preview.payload } })
    if (body.operation === 'catalog') return Response.json(catalog)
  })
  const onOpenSettings = vi.fn()
  const mount = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <PostPublishingJobs
        reference={{ projectId, id: 'launch' }}
        publications={[]}
        onChanged={() => {}}
        onOpenSettings={onOpenSettings}
      />
    </SWRConfig>,
  )
  await expect.element(mount.getByText('Needs reconciliation')).toBeVisible()
  expect(requests[0]).toEqual(
    expect.objectContaining({ operation: 'catalog', projectId, contentId: 'launch' }),
  )
  await mount
    .getByRole('button', { name: 'Connect one in Content Studio Settings' })
    .click()
  expect(onOpenSettings).toHaveBeenCalled()
  await mount.getByRole('button', { name: 'X', exact: true }).click()
  await expect.element(mount.getByRole('dialog')).toBeVisible()
  await expect.element(mount.getByText('Provider outcome is uncertain.')).toBeVisible()
  await expect.element(mount.getByText(entry.body)).toBeVisible()
})

afterEach(expectEveryRequestMocked)
