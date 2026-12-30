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
    destination: 'bluesky',
    options: {},
  },
}
const bluesky = {
  id: 'bluesky',
  label: 'Bluesky',
  api: true,
  capabilities: ['text', 'threads'],
  manualUrl: 'https://bsky.app/',
}
const catalog = {
  currentProjectId: projectId,
  projects: [{ projectId, name: 'Project one' }],
  accounts: [],
  // DEV is the inspector's default destination; these flows choose Bluesky.
  destinations: [
    {
      id: 'dev-to',
      label: 'DEV (dev.to)',
      api: true,
      capabilities: ['text'],
      manualUrl: 'https://dev.to/new',
    },
    bluesky,
  ],
  jobs: [
    {
      id: 'job-one',
      projectId,
      featureId: 'fixture-feature',
      contentId: 'launch',
      destination: 'bluesky',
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

/** Picks Bluesky in the one-destination form; DEV is the default. */
async function chooseBluesky(mount: Awaited<ReturnType<typeof render>>) {
  await mount.getByRole('combobox', { name: 'Destination' }).click()
  await mount.getByRole('option', { name: 'Bluesky' }).click()
}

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
  await chooseBluesky(mount)
  await mount.getByRole('button', { name: 'Prepare preview' }).click()
  await expect.element(mount.getByText(entry.body)).toBeVisible()
  await expect.element(mount.getByText(preview.warnings[0])).toBeVisible()
  await expect
    .element(mount.getByRole('link', { name: 'Open Bluesky' }))
    .toHaveAttribute('href', 'https://bsky.app/')
  expect(confirmPublishing).not.toHaveBeenCalled()
  await mount
    .getByRole('textbox', { name: 'Published URL' })
    .fill('https://bsky.app/profile/ada.bsky.social/post/42')
  await mount.getByRole('button', { name: 'Confirm manual publication' }).click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing).toHaveBeenCalledWith(
    expect.objectContaining({
      operation: 'record',
      fingerprint: preview.fingerprint,
      selection: expect.objectContaining({
        projectId,
        contentId: 'launch',
        destination: 'bluesky',
        accountId: undefined,
      }),
      evidence: expect.objectContaining({
        url: 'https://bsky.app/profile/ada.bsky.social/post/42',
      }),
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
  await mount.getByRole('button', { name: 'Bluesky', exact: true }).click()
  await expect.element(mount.getByRole('dialog')).toBeVisible()
  await expect.element(mount.getByText('Provider outcome is uncertain.')).toBeVisible()
  await expect.element(mount.getByText(entry.body)).toBeVisible()
})

const threadEntry = {
  ...entry,
  body: 'First post.\n\nSecond post.\n',
  media: [
    { name: 'shot.png', size: 10, lfsPointer: false },
    { name: 'clip.mov', size: 10, lfsPointer: true },
  ],
}
const account = {
  id: 'bluesky-ada',
  destination: 'bluesky',
  connected: true,
  displayName: 'Ada',
  username: 'ada',
  mode: 'api',
}
const accountCatalog = {
  ...catalog,
  accounts: [account],
  destinations: [
    catalog.destinations[0],
    {
      ...bluesky,
      options: [
        { id: 'replies', label: 'Allow replies', type: 'boolean' },
        { id: 'community', label: 'Community', type: 'text' },
      ],
    },
  ],
}

/** Mounts the inspector for the thread entry, answering catalog and preview requests. */
async function mountAccountInspector(props: { previews: unknown[] }) {
  mockApi(async ({ url, body }) => {
    if (url !== '/api/content/publishing') return
    if (body.operation === 'catalog') return Response.json(accountCatalog)
    if (body.operation === 'preview') {
      props.previews.push(body.selection)
      return Response.json({
        preview: {
          ...preview,
          account,
          warnings: [],
          payload: {
            ...preview.payload,
            text: ['First post.', 'Second post.'],
            scheduledAt: body.selection.scheduledAt,
            timeZone: body.selection.timeZone,
          },
        },
      })
    }
  })
  const onRecorded = vi.fn()
  const mount = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <PublishingInspector
        entry={threadEntry}
        reference={{ projectId, id: 'launch' }}
        disabled={false}
        onRecorded={onRecorded}
      />
    </SWRConfig>,
  )
  await mount.getByRole('tab', { name: 'One Destination' }).click()
  await chooseBluesky(mount)
  await mount.getByRole('combobox', { name: 'Publishing account' }).click()
  await mount.getByRole('option', { name: 'Ada · @ada' }).click()
  return { mount, onRecorded }
}

test('a connected account sends its options, thread, attachments and schedule for approval', async () => {
  const confirmPublishing = vi.fn(async () => ({ job: { status: 'scheduled' } }))
  vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
  const previews: unknown[] = []
  const { mount, onRecorded } = await mountAccountInspector({ previews })
  await mount
    .getByRole('checkbox', { name: 'Use blank lines to separate thread posts' })
    .click()
  await mount.getByRole('checkbox', { name: 'Allow replies' }).click()
  await mount.getByRole('textbox', { name: 'Community' }).fill('builders')
  await mount.getByRole('checkbox', { name: 'shot.png' }).click()
  // A Git LFS pointer has no bytes to publish, so it cannot be attached.
  await expect.element(mount.getByRole('checkbox', { name: /clip\.mov/ })).toBeDisabled()
  await mount
    .getByRole('textbox', { name: 'Schedule date and time (optional)' })
    .fill('2027-01-05T09:30')
  await mount.getByRole('textbox', { name: 'Schedule time zone' }).fill('UTC')
  await mount.getByRole('button', { name: 'Prepare preview' }).click()
  await expect.element(mount.getByText('Second post.')).toBeVisible()
  expect(previews).toEqual([
    expect.objectContaining({
      accountId: account.id,
      destination: 'bluesky',
      media: ['shot.png'],
      options: { replies: true, community: 'builders' },
      segments: ['First post.', 'Second post.'],
      scheduledAt: '2027-01-05T09:30:00.000Z',
      timeZone: 'UTC',
    }),
  ])
  await expect.element(mount.getByRole('button', { name: 'Copy post 2' })).toBeVisible()
  await mount.getByRole('button', { name: 'Approve schedule' }).click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing).toHaveBeenCalledWith({
    operation: 'authorize',
    fingerprint: preview.fingerprint,
    selection: previews[0],
  })
  await expect
    .element(mount.getByText('Publication authorized. Follow its status in Publishing.'))
    .toBeVisible()
  expect(onRecorded).toHaveBeenCalledOnce()
})

test('changing a field after preparing hides the stale preview, and the web cannot approve', async () => {
  const previews: unknown[] = []
  const { mount } = await mountAccountInspector({ previews })
  await mount.getByRole('button', { name: 'Prepare preview' }).click()
  const approve = mount.getByRole('button', { name: 'Approve and publish' })
  await expect.element(approve).toBeDisabled()
  await expect
    .element(
      mount.getByText(
        'Open Agent Center desktop to confirm publication or record evidence.',
      ),
    )
    .toBeVisible()
  await mount.getByRole('checkbox', { name: 'Allow replies' }).click()
  await expect.element(approve).not.toBeInTheDocument()
  await mount.getByRole('button', { name: 'Prepare preview' }).click()
  await expect.element(approve).toBeVisible()
  expect(previews).toHaveLength(2)
})

afterEach(expectEveryRequestMocked)
