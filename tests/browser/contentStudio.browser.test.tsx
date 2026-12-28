import { afterEach, expect, test, vi } from 'vitest'
import { expectEveryRequestMocked, stubApi, type ApiRequest } from './utils/stubApi'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'
import { App } from '../../src/app/App'
import { ContentOpportunities } from '../../src/modules/content/ui/ContentStudio/ContentOpportunities'
import { ContentStudio } from '../../src/modules/content/ui/ContentStudio/ContentStudio'
import { PostsBoard } from '../../src/modules/content/ui/ContentStudio/PostsHome/PostsBoard'
import { StudioMarkdown } from '../../src/modules/content/ui/ContentStudio/StudioControls'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
afterEach(expectEveryRequestMocked)

/** Requests Content Studio makes on every page, answered with their empty results. */
function studioBackground(
  request: Pick<ApiRequest, 'url' | 'body'>,
): Response | undefined {
  const { url, body } = request
  if (url.includes('/api/content/publishing') && body.operation === 'plan')
    return Response.json({ plan: { items: [] } })
  if (url.includes('/api/content/publishing') && body.operation === 'catalog')
    return Response.json({ accounts: [], destinations: [], jobs: [] })
  if (body.operation === 'generation.pending') return Response.json({ drafts: [] })
  if (body.operation === 'recovery.list') return Response.json({ edits: [] })
  // No draft was recovered for this post.
  if (body.operation === 'recovery.load') return Response.json({})
  if (body.operation === 'post.conversation') return Response.json({ conversation: null })
  if (body.operation === 'post.conversations') return Response.json({ conversations: {} })
  return undefined
}

test('the shared header switches between Projects and Settings without an app-level Content Studio', async () => {
  const initialUrl = window.location.href
  window.history.replaceState(null, '', '#/projects')
  stubApi(async ({ url }) => {
    if (url === '/api/health') return Response.json({ root: '/project-one' })
    if (url.startsWith('/api/provider-source')) return Response.json({ scope: 'project' })
    if (url === '/api/project/shortcuts') return Response.json({ shortcuts: {} })
    if (url === '/api/agents/sidebar?scope=global')
      return Response.json({ agentConversations: { groups: [] } })
    if (url === '/gateway/projects') return Response.json({ projects: [] })
    if (url === '/gateway/capabilities') return new Response('<!doctype html>')
  })

  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <App />
    </SWRConfig>,
  )
  try {
    const pages = screen.getByRole('navigation', {
      name: 'Agent Center pages',
    })
    // The page links render as pill tabs, so they expose the tab role.
    await expect.element(pages.getByRole('tab', { name: 'Settings' })).toBeVisible()
    expect(pages.getByRole('tab', { name: 'Content Studio' }).elements()).toHaveLength(0)
    await pages.getByRole('tab', { name: 'Settings' }).click()
    await expect
      .element(screen.getByRole('heading', { name: 'Agent Center settings' }))
      .toBeVisible()
    await pages.getByRole('tab', { name: 'Projects', exact: true }).click()
    await expect.element(screen.getByRole('heading', { name: 'Projects' })).toBeVisible()
  } finally {
    await screen.unmount()
    window.history.replaceState(null, '', initialUrl)
  }
})

test('post edits autosave without a Save button', async () => {
  const writes: unknown[] = []
  const catalog = {
    currentProjectId: 'project-one',
    projects: [
      { projectId: 'project-one', name: 'Project one' },
      { projectId: 'project-two', name: 'Project two' },
    ],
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
        entries: body.filters.category === 'posts' ? [entry] : [],
      })
    const metadata = {
      id: entry.id,
      title: entry.title,
      type: entry.type,
      status: entry.status,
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
    }
    if (body.operation === 'mutate') writes.push(body)
    return Response.json({
      entry: {
        ...entry,
        category: 'posts',
        metadata,
        body: body.mutation?.body ?? 'Saved copy',
        token: 'test-token',
      },
    })
  })
  const renderStudio = () =>
    render(
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <ContentStudio workspaceId='main' onOpenFile={() => {}} />
      </SWRConfig>,
    )

  const screen = await renderStudio()
  // Posts is the homepage.
  await screen.getByRole('button', { name: 'Local draft' }).click()
  // The body opens in the rich editor; the raw Markdown is on its own tab.
  const markdownTab = (view: typeof screen) =>
    view.getByRole('tab', { name: 'Markdown', exact: true }).click()
  await markdownTab(screen)
  const editor = screen.getByRole('textbox', { name: 'Markdown body' })
  await editor.fill('Unsaved draft')
  await expect
    .element(
      screen
        .getByRole('navigation', { name: 'Breadcrumb' })
        .getByText('Local draft', { exact: true }),
    )
    .toBeVisible()
  // Edits save on their own once typing pauses; there is no Save button.
  expect(
    screen.getByRole('button', { name: 'Save', exact: true }).elements(),
  ).toHaveLength(0)
  await expect.poll(() => writes.length).toBe(1)
  expect(writes).toEqual([
    {
      operation: 'mutate',
      projectId: 'project-one',
      mutation: {
        action: 'update',
        id: 'entry-one',
        expected: 'test-token',
        fields: {},
        body: 'Unsaved draft',
      },
    },
  ])
  await expect.element(screen.getByText('Saved', { exact: true })).toBeVisible()
})

test('Markdown preview renders text and approved media without loading remote images or raw HTML', async () => {
  const screen = await render(
    <StudioMarkdown
      body={
        '# Preview\n\n![Remote image](https://example.com/remote.png)\n\n<img alt="Raw image" src="https://example.com/raw.png">\n\n![Local image](./local.png)'
      }
      mediaUrl={(source) =>
        source === './local.png' ? '/fixtures/local.png' : undefined
      }
    />,
  )
  await expect.element(screen.getByRole('heading', { name: 'Preview' })).toBeVisible()
  await expect
    .element(screen.getByRole('img', { name: 'Local image' }))
    .toHaveAttribute('src', '/fixtures/local.png')
  expect(screen.getByRole('img', { name: 'Remote image' }).elements()).toHaveLength(0)
  expect(screen.getByRole('img', { name: 'Raw image' }).elements()).toHaveLength(0)
})

test('generation asks for model authorization after showing its evidence', async () => {
  const calls: string[] = []
  stubApi(async ({ url, body }) => {
    calls.push(body.operation)
    if (body.operation === 'profile.list')
      return Response.json({
        profiles: [
          {
            id: 'writer',
            name: 'Personal voice',
            scope: 'personal',
            isDefault: true,
          },
        ],
      })
    if (body.operation === 'strategy.list')
      return Response.json({
        strategies: [{ id: 'article', config: { name: 'Article', format: 'article' } }],
      })
    if (body.operation === 'models')
      return Response.json({
        models: [
          {
            id: 'fixture',
            model: 'fixture',
            enabled: true,
            runtime: 'claude',
            auth: { type: 'cli' },
          },
        ],
      })
    if (body.operation === 'preview')
      return Response.json({
        preview: {
          writing: {
            profile: { name: 'Personal voice', version: 1 },
            strategy: { name: 'Article', version: 1 },
            conflicts: [],
          },
          model: { name: 'fixture', mechanism: 'authenticated-cli' },
          authorizationKey: 'authorization',
          evidence: {
            limitations: [],
            facts: [
              {
                id: 'fixture',
                text: 'Measured 20 ms.',
                provenance: 'verified',
              },
            ],
          },
          exampleCount: 0,
        },
      })
    return studioBackground({ url, body })
  })
  const { ContentGeneration } =
    await import('../../src/modules/content/ui/ContentStudio/ContentGeneration')
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentGeneration
        target={{
          projectId: 'one',
          sources: { contextIds: ['feature:fixture'] },
        }}
        onClose={() => {}}
        onSaved={() => {}}
      />
    </SWRConfig>,
  )
  await screen.getByRole('combobox', { name: 'Model', exact: true }).click()
  await screen.getByRole('option', { name: 'fixture · Claude Code sign-in' }).click()
  await screen.getByRole('button', { name: 'Inspect evidence' }).click()
  await screen.getByText('Evidence for this generation', { exact: true }).click()
  await expect.element(screen.getByText('Measured 20 ms.')).toBeVisible()
  const generate = screen.getByRole('button', {
    name: 'Generate draft',
    exact: true,
  })
  await expect.element(generate).toBeDisabled()
  expect(calls).not.toContain('generate')
  await screen.getByRole('checkbox', { name: /Authorize sending this evidence/ }).click()
  await expect.element(generate).toBeEnabled()
})

test('opportunity controls keep advanced filters out of the browsing view', async () => {
  stubApi(async ({ url, body }) => {
    if (body.operation === 'projects' || body.operation === 'list')
      return Response.json({
        currentProjectId: 'project-one',
        projects: [{ projectId: 'project-one', name: 'Project one' }],
        entries: [],
        diagnostics: [],
      })
    if (body.operation === 'opportunities') return Response.json({ opportunities: [] })
    if (body.operation === 'generation.pending') return Response.json({ drafts: [] })
    if (body.operation === 'recovery.list') return Response.json({ edits: [] })
    return studioBackground({ url, body })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' onOpenFile={() => {}} />
    </SWRConfig>,
  )
  await screen.getByRole('button', { name: 'Opportunities', exact: true }).click()
  await expect.element(screen.getByText('No opportunities yet')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Feature ID' }).elements()).toHaveLength(0)
  await screen.getByRole('button', { name: 'Filters', exact: true }).click()
  await screen.getByRole('textbox', { name: 'Feature ID' }).fill('test-feature')
  await expect.element(screen.getByText('No matching opportunities')).toBeVisible()
  await screen.getByRole('button', { name: 'Clear filters', exact: true }).click()
  await expect.element(screen.getByText('No opportunities yet')).toBeVisible()
  await screen.getByRole('button', { name: 'Opportunity actions' }).click()
  expect(screen.getByRole('menuitem', { name: /changelog/i }).elements()).toHaveLength(0)
})

test('conversations tab lists tracked conversation titles and their discovery outcome', async () => {
  stubApi(async ({ url, body }) => {
    if (url === '/api/knowledge') return Response.json({ contexts: [], diagnostics: [] })
    if (body.operation === 'projects' || body.operation === 'list')
      return Response.json({
        currentProjectId: 'project-one',
        projects: [{ projectId: 'project-one', name: 'Project one' }],
        entries: [],
        diagnostics: [],
      })
    if (body.operation === 'conversations')
      return Response.json({
        conversations: [
          {
            conversationId: 'external:one',
            source: 'external:claude-code',
            sourceLabel: 'Claude Code session',
            title: 'Add offline support to the sync pipeline',
            messages: 4,
            lastActivityAt: '2026-12-03T10:00:00.000Z',
            outcome: 'opportunity',
          },
          {
            conversationId: 'external:two',
            source: 'external:codex',
            sourceLabel: 'Codex session',
            title: 'Make the button color blue',
            messages: 2,
            lastActivityAt: '2026-12-02T10:00:00.000Z',
            outcome: 'small-change',
          },
        ],
      })
    return studioBackground({ url, body })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' onOpenFile={() => {}} />
    </SWRConfig>,
  )
  await screen.getByRole('button', { name: 'Settings', exact: true }).click()
  await screen.getByRole('tab', { name: 'Sources' }).click()
  await expect
    .element(screen.getByText('Add offline support to the sync pipeline'))
    .toBeVisible()
  await expect.element(screen.getByText('Claude Code session')).toBeVisible()
  await expect.element(screen.getByText('Small change')).toBeVisible()
})

test('exploring a conversation starts a Content Agent chat with the conversation attached', async () => {
  const posts: { url: string; body: Record<string, unknown> }[] = []
  const uploads: string[] = []
  stubApi(async ({ url, body, init }) => {
    if (url === '/api/knowledge') return Response.json({ contexts: [], diagnostics: [] })
    if (url === '/api/chat-attachments?name=conversation.md') {
      uploads.push(await new Response(init?.body).text())
      return Response.json({ uploadId: 'upload-1', name: 'conversation.md' })
    }
    posts.push({ url: String(url), body })
    if (String(url).endsWith('/api/agent-conversations'))
      return Response.json({ conversation: { id: 'creator-chat' } }, { status: 201 })
    if (String(url).includes('/api/agent-conversations/creator-chat/messages'))
      return Response.json({ ok: true })
    if (body.operation === 'projects' || body.operation === 'list')
      return Response.json({
        currentProjectId: 'project-one',
        projects: [{ projectId: 'project-one', name: 'Project one' }],
        entries: [],
        diagnostics: [],
      })
    if (body.operation === 'conversations')
      return Response.json({
        conversations: [
          {
            conversationId: 'external:one',
            source: 'external:claude-code',
            sourceLabel: 'Claude Code session',
            title: 'Creator offer ghosting',
            messages: 135,
            lastActivityAt: '2026-12-04T10:00:00.000Z',
            outcome: 'opportunity',
          },
        ],
      })
    if (body.operation === 'conversation.brief')
      return Response.json({
        title: 'Creator offer ghosting',
        sourceLabel: 'Claude Code session',
        messages: 135,
        markdown: '# Creator offer ghosting\n\n## Transcript\n',
      })
    return studioBackground({ url, body })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' onOpenFile={() => {}} />
    </SWRConfig>,
  )
  await screen.getByRole('button', { name: 'Settings', exact: true }).click()
  await screen.getByRole('tab', { name: 'Sources' }).click()
  await screen.getByRole('button', { name: 'Explore Creator offer ghosting' }).click()
  await expect
    .poll(() => posts.some((post) => post.url.includes('/creator-chat/messages')))
    .toBe(true)
  const created = posts.find((post) => post.url.endsWith('/api/agent-conversations'))
  expect(created?.body).toEqual({
    typeId: 'content-agent',
    title: 'Content ideas: Creator offer ghosting',
  })
  const kickoff = posts.find((post) => post.url.includes('/creator-chat/messages'))!
  expect(String(kickoff.body.message)).toContain('"Creator offer ghosting"')
  expect(uploads).toEqual(['# Creator offer ghosting\n\n## Transcript\n'])
  expect(kickoff.body.attachments).toEqual([
    { uploadId: 'upload-1', name: 'conversation.md' },
  ])
  expect(window.location.hash).toContain('conversation=creator-chat')
})

test('opportunities show their evidence and support generation and multi-selection', async () => {
  const opportunity = (id: string, projectId: string, title: string) => ({
    id,
    projectId,
    title: 'pipeline',
    angle: 'Explain the implementation.',
    fingerprint: 'current',
    status: 'suggested',
    updatedAt: '2026-12-08T10:00:00.000Z',
    reasons: [],
    limitations: [],
    formats: ['development-update'],
    recordIds: [],
    milestones: [],
    brief: {
      title,
      summary: 'The lookup uses a smaller index.',
      source: 'Development record',
      evidenceId: 'proof',
      verification: 'recorded',
      merge: 'unconfirmed',
      topicOnly: false,
    },
  })
  stubApi(async ({ url, body }) => {
    if (body.operation === 'opportunities')
      return Response.json({
        opportunities: [
          opportunity('first', 'one', 'Search uses a smaller index'),
          opportunity('second', 'one', 'Cache keeps repeated work local'),
          opportunity('third', 'one', 'Sync queues offline writes'),
        ],
      })
    if (body.operation === 'opportunity.evidence')
      return Response.json({
        facts: [
          {
            id: 'proof',
            text: 'The fixture scanned 20 rows.',
            provenance: 'verified',
            kind: 'knowledge',
          },
        ],
        factSources: [{ id: 'proof', references: ['https://example.com/review'] }],
        limitations: ['Only the fixture was measured.'],
      })
    if (body.operation === 'opportunity.related') return Response.json({ entries: [] })
    return studioBackground({ url, body })
  })
  const generate = vi.fn()
  const screen = await render(
    <div className='@container'>
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <ContentOpportunities
          active
          projectId='one'
          onGenerate={generate}
          onOpen={() => {}}
        />
      </SWRConfig>
    </div>,
  )
  await expect.element(screen.getByText('The fixture scanned 20 rows.')).toBeVisible()
  await expect
    .element(screen.getByRole('link', { name: 'Open source' }))
    .toHaveAttribute('href', 'https://example.com/review')
  await expect.element(screen.getByText('Approved merge unconfirmed')).toBeVisible()
  await screen.getByRole('button', { name: 'View evidence and limitations' }).click()
  await expect.element(screen.getByText('Only the fixture was measured.')).toBeVisible()
  await screen.getByRole('button', { name: 'Generate draft', exact: true }).click()
  expect(generate).toHaveBeenLastCalledWith({
    projectId: 'one',
    sources: { opportunityIds: ['first'] },
  })

  await screen.getByRole('button', { name: 'Start from context' }).click()
  expect(generate).toHaveBeenLastCalledWith({
    projectId: 'one',
    sources: { featureIds: [] },
  })

  await screen.getByRole('button', { name: 'Select multiple' }).click()
  const combined = screen.getByRole('button', {
    name: 'Generate combined draft',
  })
  await screen
    .getByRole('checkbox', { name: 'Select Search uses a smaller index' })
    .click()
  await expect.element(combined).toBeDisabled()
  await screen
    .getByRole('checkbox', { name: 'Select Cache keeps repeated work local' })
    .click()
  await expect.element(screen.getByRole('status')).toHaveTextContent('2 selected')
  await combined.click()
  expect(generate).toHaveBeenLastCalledWith({
    projectId: 'one',
    sources: { opportunityIds: ['first', 'second'] },
  })
})

const studioCatalog = {
  currentProjectId: 'project-one',
  projects: [{ projectId: 'project-one', name: 'Project one' }],
  diagnostics: [],
}
const postRow = (props: { id: string; title: string; status: string }) => ({
  ...props,
  projectId: 'project-one',
  path: 'content/posts/' + props.id,
  type: 'article',
  featureId: null,
  updatedAt: '2026-12-04T10:00:00.000Z',
  media: [],
  hasContext: false,
  diagnostics: [],
  publications:
    props.status === 'published'
      ? [{ destination: 'x', status: 'published' as const }]
      : [],
})
const postEntry = (props: { id: string; title: string; status: string }) => ({
  path: 'content/posts/' + props.id,
  category: 'posts',
  metadata: {
    id: props.id,
    title: props.title,
    type: 'article',
    status: props.status,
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
  body: 'Body',
  token: 'token-' + props.id,
  diagnostics: [],
  media: [],
})

test('the posts homepage toggles between a table and a board with publishing-owned columns', async () => {
  localStorage.removeItem('agent-center:content-studio:posts-layout')
  const rows = [
    postRow({ id: 'drafted', title: 'Drafted post', status: 'draft' }),
    postRow({ id: 'live', title: 'Live post', status: 'published' }),
  ]
  const writes: Record<string, unknown>[] = []
  let lists = 0
  stubApi(async ({ url, body }) => {
    if (body.operation === 'projects') return Response.json(studioCatalog)
    if (body.operation === 'list') {
      lists += 1
      return Response.json({ ...studioCatalog, entries: rows })
    }
    if (body.operation === 'post.conversations')
      return Response.json({
        conversations: { drafted: { id: 'c', unread: true } },
      })
    if (body.operation === 'load') {
      const row = rows.find((item) => item.id === body.id)!
      return Response.json({ entry: postEntry(row) })
    }
    if (body.operation === 'mutate') {
      writes.push(body.mutation)
      return Response.json({})
    }
    return studioBackground({ url, body })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' />
    </SWRConfig>,
  )
  await expect.element(screen.getByRole('button', { name: 'Create post' })).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'Settings', exact: true }))
    .toBeVisible()
  await expect
    .element(screen.getByRole('cell', { name: 'Status', exact: true }))
    .toBeVisible()
  // The table shows title, updated, the publish or schedule date and status.
  expect(
    screen
      .getByRole('row')
      .first()
      .getByRole('cell')
      .elements()
      .map((cell) => cell.textContent),
  ).toEqual(['Title', 'Updated', 'Published / Scheduled', 'Status'])
  await expect
    .element(screen.getByRole('img', { name: 'Unread Content Agent reply' }))
    .toBeVisible()
  expect(screen.getByRole('tab', { name: 'Drafts' }).elements()).toHaveLength(0)
  expect(screen.getByRole('tab', { name: 'Publishing' }).elements()).toHaveLength(0)

  const search = screen.getByRole('searchbox', { name: 'Search' })
  await search.click()
  await userEvent.keyboard('{ArrowDown}')
  await expect.element(screen.getByRole('button', { name: 'Drafted post' })).toHaveFocus()
  await userEvent.keyboard('{ArrowDown}')
  await expect.element(screen.getByRole('button', { name: 'Live post' })).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  await expect.element(search).toHaveFocus()

  await screen.getByRole('tab', { name: 'Board' }).click()
  await expect.element(screen.getByRole('region', { name: 'Scheduled' })).toBeVisible()
  expect(localStorage.getItem('agent-center:content-studio:posts-layout')).toBe('board')
  await search.click()
  await userEvent.keyboard('{ArrowDown}')
  await expect.element(screen.getByRole('button', { name: 'Drafted post' })).toHaveFocus()

  // A published post can only be archived by hand.
  await screen.getByRole('button', { name: 'Move Live post' }).click()
  expect(
    screen
      .getByRole('menuitem')
      .elements()
      .map((item) => item.textContent),
  ).toEqual(['Move to archived'])
  await screen.getByRole('menuitem', { name: 'Move to archived' }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toEqual({
    action: 'archive',
    id: 'live',
    expected: 'token-live',
  })

  // A draft moves between the editorial columns, never into publishing ones.
  await screen.getByRole('button', { name: 'Move Drafted post' }).click()
  expect(
    screen
      .getByRole('menuitem')
      .elements()
      .map((item) => item.textContent),
  ).toEqual(['Move to in review', 'Move to approved', 'Move to archived'])
  const listed = lists
  await screen.getByRole('menuitem', { name: 'Move to approved' }).click()
  await expect.poll(() => writes.length).toBe(2)
  expect(writes[1]).toEqual({
    action: 'update',
    id: 'drafted',
    expected: 'token-drafted',
    fields: { status: 'approved' },
  })
  // Each move refreshes the board.
  await expect.poll(() => lists).toBeGreaterThan(listed)
  localStorage.removeItem('agent-center:content-studio:posts-layout')
})

test('dragging a post moves it to an editorial column and rejects publishing-owned targets', async () => {
  const onMove = vi.fn(async () => undefined)
  const rows = [postRow({ id: 'drafted', title: 'Drafted post', status: 'draft' })]
  const screen = await render(
    <PostsBoard rows={rows} chats={{}} onOpen={() => undefined} onMove={onMove} />,
  )
  const drag = screen.getByRole('button', { name: 'Drag Drafted post' })
  await drag.dropTo(screen.getByRole('region', { name: 'Scheduled' }), { steps: 12 })
  expect(onMove).not.toHaveBeenCalled()
  await drag.dropTo(screen.getByRole('region', { name: 'In review' }), { steps: 12 })
  await expect.poll(() => onMove.mock.calls.length).toBe(1)
  expect(onMove).toHaveBeenCalledWith({ row: rows[0], status: 'in-review' })
})

test('the posts calendar shows published posts and scheduled sends on their days', async () => {
  localStorage.removeItem('agent-center:content-studio:posts-layout')
  const now = new Date()
  const published = new Date(now.getFullYear(), now.getMonth(), 2, 9, 30)
  const scheduled = new Date(now.getFullYear(), now.getMonth(), 27, 14)
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 5, 11)
  const rows = [
    {
      ...postRow({ id: 'live', title: 'Live post', status: 'published' }),
      publications: [
        { destination: 'x', status: 'published', publishedAt: published.toISOString() },
      ],
    },
    postRow({ id: 'queued', title: 'Queued post', status: 'scheduled' }),
    postRow({ id: 'drafted', title: 'Drafted post', status: 'draft' }),
  ]
  const opened: string[] = []
  stubApi(async ({ url, body }) => {
    if (String(url).includes('/api/content/publishing'))
      return Response.json({
        ...studioCatalog,
        plan: { items: [] },
        accounts: [],
        destinations: [{ id: 'x', label: 'X' }],
        jobs: [
          {
            projectId: 'project-one',
            contentId: 'queued',
            title: 'Queued post',
            destination: 'x',
            status: 'scheduled',
            scheduledAt: scheduled.toISOString(),
            dueAt: scheduled.getTime(),
          },
          {
            projectId: 'project-one',
            contentId: 'queued',
            title: 'Queued post',
            destination: 'x',
            status: 'scheduled',
            scheduledAt: nextMonth.toISOString(),
            dueAt: nextMonth.getTime(),
          },
        ],
      })
    if (body.operation === 'projects') return Response.json(studioCatalog)
    if (body.operation === 'list')
      return Response.json({ ...studioCatalog, entries: rows })
    if (body.operation === 'post.conversations')
      return Response.json({ conversations: {} })
    if (body.operation === 'load') {
      opened.push(body.id)
      const row = rows.find((item) => item.id === body.id)!
      return Response.json({ entry: postEntry(row) })
    }
    return studioBackground({ url, body })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' />
    </SWRConfig>,
  )
  await screen.getByRole('tab', { name: 'Calendar' }).click()
  expect(localStorage.getItem('agent-center:content-studio:posts-layout')).toBe(
    'calendar',
  )
  const month = screen.getByRole('grid', { name: 'Month' })
  const day = (date: Date) =>
    month.getByRole('gridcell', {
      name: new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(date),
    })
  await expect
    .element(day(published).getByRole('button', { name: /^Live post, published/ }))
    .toBeVisible()
  await expect
    .element(
      day(scheduled).getByRole('button', { name: /^Queued post, scheduled .* on X$/ }),
    )
    .toBeVisible()
  // Drafts have no date on the calendar.
  expect(month.getByRole('button', { name: /Drafted post/ }).elements()).toHaveLength(0)
  expect(month.getByRole('button', { name: /Queued post/ }).elements()).toHaveLength(1)

  await screen.getByRole('button', { name: 'Next month' }).click()
  await expect
    .element(day(nextMonth).getByRole('button', { name: /^Queued post, scheduled/ }))
    .toBeVisible()
  await screen.getByRole('button', { name: 'Today' }).click()
  await day(published)
    .getByRole('button', { name: /^Live post/ })
    .click()
  await expect.poll(() => opened).toContain('live')
  localStorage.removeItem('agent-center:content-studio:posts-layout')
})

test('Content Studio Settings holds sources, writing settings, publishing accounts and scheduling', async () => {
  stubApi(async ({ url, body }) => {
    if (url === '/api/knowledge') return Response.json({ contexts: [], diagnostics: [] })
    if (String(url).includes('/api/content/publishing'))
      return Response.json({
        ...studioCatalog,
        plan: { items: [] },
        publishesHere: true,
        accounts: [],
        destinations: [],
        jobs: [],
      })
    if (body.operation === 'projects' || body.operation === 'list')
      return Response.json({ ...studioCatalog, entries: [] })
    return studioBackground({ url, body })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' />
    </SWRConfig>,
  )
  await screen.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect
    .element(screen.getByRole('heading', { name: 'Content Studio Settings' }))
    .toBeVisible()
  for (const name of [
    'Publishing Accounts',
    'Sources',
    'Writing Style',
    'Video Style',
    'Scheduling',
  ])
    await expect.element(screen.getByRole('tab', { name })).toBeVisible()
  expect(
    screen
      .getByRole('tab')
      .elements()
      .map((tab) => tab.textContent),
  ).toEqual([
    'Publishing Accounts',
    'Sources',
    'Writing Style',
    'Video Style',
    'Scheduling',
  ])
  await expect
    .element(screen.getByRole('tab', { name: 'Publishing Accounts' }))
    .toHaveAttribute('aria-selected', 'true')
  // Each Mac chooses whether it publishes this project's scheduled posts.
  await screen.getByRole('tab', { name: 'Scheduling' }).click()
  await expect
    .element(
      screen.getByRole('switch', {
        name: 'Publish this project’s scheduled posts from this Mac',
      }),
    )
    .toHaveAttribute('aria-checked', 'true')
  // The title goes back too, not only the arrow.
  await screen.getByText('Content Studio Settings', { exact: true }).click()
  await expect
    .element(screen.getByRole('heading', { name: 'Content Studio', exact: true }))
    .toBeVisible()
})

function postAgentApi(props: {
  posts: { url: string; body: Record<string, unknown> }[]
  conversation: () => { id: string } | null
  onCreate?: () => void
}) {
  const draft = { id: 'launch', title: 'Launch notes', status: 'draft' }
  return async ({ url, body }: ApiRequest) => {
    props.posts.push({ url: String(url), body })
    if (String(url).includes('/api/content/publishing'))
      return Response.json({
        ...studioCatalog,
        plan: { items: [] },
        accounts: [],
        destinations: [],
        jobs: [],
      })
    if (!String(url).startsWith('/api/content')) return undefined
    if (body.operation === 'projects') return Response.json(studioCatalog)
    if (body.operation === 'list')
      return Response.json({ ...studioCatalog, entries: [postRow(draft)] })
    if (body.operation === 'post.conversations')
      return Response.json({ conversations: {} })
    if (body.operation === 'post.conversation') {
      if (body.create) props.onCreate?.()
      return Response.json({ conversation: props.conversation() })
    }
    if (body.operation === 'mutate') return Response.json({ entry: postEntry(draft) })
    if (body.operation === 'load') return Response.json({ entry: postEntry(draft) })
    return studioBackground({ url, body })
  }
}

test('a post opens its Content Agent conversation in the agents rail, not beside the editor', async () => {
  window.location.hash = '#/'
  const posts: { url: string; body: Record<string, unknown> }[] = []
  let created = false
  stubApi(
    postAgentApi({
      posts,
      conversation: () => (created ? { id: 'post-chat' } : null),
      onCreate: () => (created = true),
    }),
  )
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' />
    </SWRConfig>,
  )
  await screen.getByRole('button', { name: 'Launch notes' }).click()
  await expect.element(screen.getByRole('button', { name: 'Start agent' })).toBeVisible()
  expect(document.querySelector('[aria-label="Content Agent chat"]')).toBeNull()
  await screen.getByRole('button', { name: 'Start agent' }).click()
  await expect.poll(() => window.location.hash).toContain('conversation=post-chat')
  await expect.element(screen.getByRole('button', { name: 'Open agent' })).toBeVisible()
  expect(
    posts.find((post) => post.body.operation === 'post.conversation' && post.body.create)
      ?.body,
  ).toEqual({
    operation: 'post.conversation',
    projectId: 'project-one',
    id: 'launch',
    create: true,
  })
})

test('creating a post starts its Content Agent conversation in the agents rail', async () => {
  window.location.hash = '#/'
  const posts: { url: string; body: Record<string, unknown> }[] = []
  stubApi(postAgentApi({ posts, conversation: () => ({ id: 'post-chat' }) }))
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' />
    </SWRConfig>,
  )
  await screen.getByRole('button', { name: 'Create post' }).click()
  await screen.getByRole('textbox', { name: 'Title' }).fill('Launch notes')
  await screen.getByRole('dialog').getByRole('button', { name: 'Create post' }).click()
  await expect.poll(() => window.location.hash).toContain('conversation=post-chat')
  const order = posts.flatMap((post) =>
    post.body.operation === 'mutate' ||
    (post.body.operation === 'post.conversation' && post.body.create)
      ? [String(post.body.operation)]
      : [],
  )
  expect(order).toEqual(['mutate', 'post.conversation'])
})

test('a section that fails to render shows its error and leaves the posts page usable', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  stubApi(async ({ url, body }) => {
    // A malformed plan: the planned schedule cannot read its items.
    if (url.includes('/api/content/publishing') && body.operation === 'plan')
      return Response.json({})
    if (body.operation === 'projects') return Response.json(studioCatalog)
    if (body.operation === 'list')
      return Response.json({
        ...studioCatalog,
        entries: [postRow({ id: 'kept', title: 'Still listed', status: 'draft' })],
      })
    return studioBackground({ url, body })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' />
    </SWRConfig>,
  )
  await expect
    .element(screen.getByRole('alert').getByText('Planned schedule could not be shown'))
    .toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'Create post' })).toBeVisible()
  await expect.element(screen.getByText('Still listed')).toBeVisible()
})
