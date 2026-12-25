import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'
import { expectEveryRequestMocked, stubApi } from './utils/stubApi'
import { ContentStudio } from '../../src/modules/content/ui/ContentStudio/ContentStudio'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
afterEach(expectEveryRequestMocked)

test('the post menu sets the editorial status by hand, including publishing statuses', async () => {
  const writes: unknown[] = []
  const catalog = {
    currentProjectId: 'project-one',
    projects: [{ projectId: 'project-one', name: 'Project one' }],
    diagnostics: [],
  }
  const entry = {
    path: 'content/posts/local-draft',
    id: 'entry-one',
    title: 'Local draft',
    status: 'draft',
    type: 'article',
    projectId: 'project-one',
    diagnostics: [],
    media: [],
    publications: [],
  }
  let status = 'draft'
  stubApi(async ({ url, body }) => {
    if (String(url).includes('/api/content/publishing'))
      return Response.json({
        ...catalog,
        plan: { items: [] },
        accounts: [],
        destinations: [],
        jobs: [],
      })
    if (body.operation === 'post.conversation')
      return Response.json({ conversation: null })
    if (body.operation === 'post.conversations')
      return Response.json({ conversations: {} })
    if (body.operation === 'projects') return Response.json(catalog)
    if (body.operation === 'list')
      return Response.json({
        ...catalog,
        entries: body.filters.category === 'posts' ? [{ ...entry, status }] : [],
      })
    if (body.operation === 'mutate') {
      writes.push(body)
      status = body.mutation?.fields?.status ?? status
    }
    return Response.json({
      entry: {
        ...entry,
        category: 'posts',
        metadata: {
          id: entry.id,
          title: entry.title,
          type: entry.type,
          status,
          tags: [],
          audience: [],
          destinations: [],
          contexts: [],
          features: [],
          relatedPosts: [],
          revisions: [],
          knowledgeRecords: [],
          conversations: [],
          media: [],
          publications: [],
        },
        body: 'Saved copy',
        token: 'test-token',
      },
    })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' onOpenFile={() => {}} />
    </SWRConfig>,
  )
  await screen.getByRole('button', { name: 'Local draft' }).click()
  await screen.getByRole('button', { name: 'More post actions' }).click()
  await screen.getByRole('menuitem', { name: 'Status: Draft' }).click()
  await screen.getByRole('menuitemradio', { name: 'Published' }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes).toEqual([
    {
      operation: 'mutate',
      projectId: 'project-one',
      mutation: {
        action: 'update',
        id: 'entry-one',
        expected: 'test-token',
        fields: { status: 'published' },
      },
    },
  ])
  await screen.getByRole('button', { name: 'More post actions' }).click()
  await expect
    .element(screen.getByRole('menuitem', { name: 'Status: Published' }))
    .toBeVisible()
})
