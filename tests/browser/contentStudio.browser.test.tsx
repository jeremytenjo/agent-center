import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'
import { App } from '../../src/App'
import { ContentOpportunities } from '../../src/modules/content/ui/ContentStudio/ContentOpportunities'
import { ContentStudio } from '../../src/modules/content/ui/ContentStudio/ContentStudio'
import { StudioMarkdown } from '../../src/modules/content/ui/ContentStudio/StudioControls'

afterEach(() => vi.unstubAllGlobals())

test('the shared header switches between Projects, Content Studio, and Settings', async () => {
  const initialUrl = window.location.href
  window.history.replaceState(null, '', '#/projects')
  const requests: { operation: string; all?: boolean; projectId?: string }[] = []
  const catalog = {
    currentProjectId: 'project-one',
    projects: [
      { projectId: 'project-one', name: 'Project one' },
      { projectId: 'project-two', name: 'Project two' },
    ],
    diagnostics: [],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, request?: RequestInit) => {
      if (url === '/api/health') return Response.json({ root: '/project-one' })
      if (url.startsWith('/api/provider-source'))
        return Response.json({ scope: 'project' })
      const body = JSON.parse(String(request?.body))
      requests.push(body)
      return Response.json({ ...catalog, entries: [] })
    }),
  )

  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <App />
    </SWRConfig>,
  )
  try {
    await screen.getByRole('link', { name: 'Content Studio' }).click()
    await expect
      .element(screen.getByRole('heading', { name: 'Content Studio' }))
      .toBeVisible()
    expect(window.location.hash).toBe('#/content-studio')
    await expect
      .element(screen.getByRole('tab', { name: 'Opportunities' }))
      .toHaveAttribute('aria-selected', 'true')
    await screen.getByRole('tab', { name: 'Drafts' }).click()
    await expect
      .poll(() => requests.some((body) => body.operation === 'list' && body.all))
      .toBe(true)
    await screen.getByRole('combobox', { name: 'Project scope' }).click()
    await screen.getByRole('option', { name: 'Project two' }).click()
    await expect
      .poll(() =>
        requests.some(
          (body) =>
            body.operation === 'list' && body.projectId === 'project-two' && !body.all,
        ),
      )
      .toBe(true)
    const pages = screen.getByRole('navigation', { name: 'Agent Center pages' })
    await pages.getByRole('link', { name: 'Settings' }).click()
    await expect
      .element(screen.getByRole('heading', { name: 'Agent Center settings' }))
      .toBeVisible()
    await expect
      .element(screen.getByRole('tablist', { name: 'Agent Center settings sections' }))
      .toBeVisible()
    await pages.getByRole('link', { name: 'Content Studio' }).click()
    await expect
      .element(screen.getByRole('heading', { name: 'Content Studio' }))
      .toBeVisible()
    await pages.getByRole('link', { name: 'Projects', exact: true }).click()
    await expect.element(screen.getByRole('heading', { name: 'Projects' })).toBeVisible()
  } finally {
    await screen.unmount()
    window.history.replaceState(null, '', initialUrl)
  }
})

test('switching editorial tabs and reopening keeps an unsaved draft bound to its project', async () => {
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
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, request?: RequestInit) => {
      const body = JSON.parse(String(request?.body))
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
    }),
  )
  const renderStudio = () =>
    render(
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <ContentStudio workspaceId='main' onOpenFile={() => {}} />
      </SWRConfig>,
    )

  const screen = await renderStudio()
  await screen.getByRole('tab', { name: 'Drafts' }).click()
  await screen.getByRole('button', { name: 'Local draft' }).click()
  // The body opens in the rich editor; the raw Markdown is on its own tab.
  const markdownTab = (view: typeof screen) =>
    view.getByRole('tab', { name: 'Markdown', exact: true }).click()
  await markdownTab(screen)
  const editor = screen.getByRole('textbox', { name: 'Markdown body' })
  await editor.fill('Unsaved draft')
  await screen.getByRole('tab', { name: 'Changelog' }).click()
  await screen.getByRole('tab', { name: 'Posts' }).click()
  await markdownTab(screen)
  await expect.element(editor).toHaveValue('Unsaved draft')
  await expect.element(screen.getByText('Project one / Project content')).toBeVisible()
  await screen.unmount()
  const reopened = await renderStudio()
  await reopened.getByRole('tab', { name: 'Drafts' }).click()
  await markdownTab(reopened)
  await expect
    .element(reopened.getByRole('textbox', { name: 'Markdown body' }))
    .toHaveValue('Unsaved draft')
  await reopened.getByRole('button', { name: 'Save', exact: true }).click()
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
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, request?: RequestInit) => {
      const body = JSON.parse(String(request?.body))
      calls.push(body.operation)
      if (body.operation === 'profile.list')
        return Response.json({
          profiles: [
            { id: 'writer', name: 'Personal voice', scope: 'personal', isDefault: true },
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
              facts: [{ id: 'fixture', text: 'Measured 20 ms.', provenance: 'verified' }],
            },
            exampleCount: 0,
          },
        })
      return Response.json({})
    }),
  )
  const { ContentGeneration } =
    await import('../../src/modules/content/ui/ContentStudio/ContentGeneration')
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentGeneration
        target={{ projectId: 'one', sources: { contextIds: ['feature:fixture'] } }}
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
  const generate = screen.getByRole('button', { name: 'Generate draft', exact: true })
  await expect.element(generate).toBeDisabled()
  expect(calls).not.toContain('generate')
  await screen.getByRole('checkbox', { name: /Authorize sending this evidence/ }).click()
  await expect.element(generate).toBeEnabled()
})

test('opportunity controls keep advanced filters and changelog policy out of the browsing view', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, request?: RequestInit) => {
      const body = JSON.parse(String(request?.body))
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
      if (body.operation === 'policy.get')
        return Response.json({ policy: { mode: 'suggest' } })
      return Response.json({})
    }),
  )
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' onOpenFile={() => {}} />
    </SWRConfig>,
  )
  await screen.getByRole('tab', { name: 'Opportunities' }).click()
  await expect.element(screen.getByText('No opportunities yet')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Feature ID' }).elements()).toHaveLength(0)
  await screen.getByRole('button', { name: 'Filters', exact: true }).click()
  await screen.getByRole('textbox', { name: 'Feature ID' }).fill('test-feature')
  await expect.element(screen.getByText('No matching opportunities')).toBeVisible()
  await screen.getByRole('button', { name: 'Clear filters', exact: true }).click()
  await expect.element(screen.getByText('No opportunities yet')).toBeVisible()
  await screen.getByRole('button', { name: 'Opportunity actions' }).click()
  await screen.getByRole('menuitem', { name: 'Changelog policy' }).click()
  const policy = screen.getByRole('dialog', { name: 'Changelog policy' })
  await expect
    .element(policy.getByRole('combobox', { name: 'After an approved merge' }))
    .toHaveTextContent('Suggest a changelog')
})

test('conversations tab lists tracked conversation titles and their discovery outcome', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, request?: RequestInit) => {
      if (url === '/api/knowledge')
        return Response.json({ contexts: [], diagnostics: [] })
      const body = JSON.parse(String(request?.body))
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
      return Response.json({})
    }),
  )
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' onOpenFile={() => {}} />
    </SWRConfig>,
  )
  await screen.getByRole('tab', { name: 'Sources' }).click()
  await screen.getByRole('tab', { name: 'Conversations' }).click()
  await expect
    .element(screen.getByText('Add offline support to the sync pipeline'))
    .toBeVisible()
  await expect.element(screen.getByText('Claude Code session')).toBeVisible()
  await expect.element(screen.getByText('Small change')).toBeVisible()
})

test('exploring a conversation starts a Content Creator chat with the conversation attached', async () => {
  const posts: { url: string; body: Record<string, unknown> }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, request?: RequestInit) => {
      if (url === '/api/knowledge')
        return Response.json({ contexts: [], diagnostics: [] })
      const body = JSON.parse(String(request?.body ?? '{}'))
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
      return Response.json({})
    }),
  )
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <ContentStudio workspaceId='main' onOpenFile={() => {}} />
    </SWRConfig>,
  )
  await screen.getByRole('tab', { name: 'Sources' }).click()
  await screen.getByRole('tab', { name: 'Conversations' }).click()
  await screen.getByRole('button', { name: 'Explore Creator offer ghosting' }).click()
  await expect
    .poll(() => posts.some((post) => post.url.includes('/creator-chat/messages')))
    .toBe(true)
  const created = posts.find((post) => post.url.endsWith('/api/agent-conversations'))
  expect(created?.body).toEqual({
    typeId: 'content-creator',
    title: 'Content ideas: Creator offer ghosting',
  })
  const kickoff = posts.find((post) => post.url.includes('/creator-chat/messages'))!
  expect(String(kickoff.body.message)).toContain('"Creator offer ghosting"')
  expect(kickoff.body.attachments).toEqual([
    {
      name: 'conversation.md',
      data: btoa('# Creator offer ghosting\n\n## Transcript\n'),
    },
  ])
  expect(window.location.hash).toContain('conversation=creator-chat')
})

test('opportunities show their evidence and support project-scoped generation and multi-selection', async () => {
  const projects = [
    { projectId: 'one', name: 'First project' },
    { projectId: 'two', name: 'Second project' },
  ]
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
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, request?: RequestInit) => {
      const body = JSON.parse(String(request?.body))
      if (body.operation === 'opportunities')
        return Response.json({
          opportunities: [
            opportunity('first', 'one', 'Search uses a smaller index'),
            opportunity('second', 'one', 'Cache keeps repeated work local'),
            opportunity('third', 'two', 'Sync queues offline writes'),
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
      return Response.json({ entries: [] })
    }),
  )
  const generate = vi.fn()
  const screen = await render(
    <div className='@container'>
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <ContentOpportunities
          active
          global
          projects={projects}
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
  const picker = screen.getByRole('dialog', { name: 'Start from context' })
  await expect
    .element(picker.getByRole('button', { name: 'Continue to draft' }))
    .toBeDisabled()
  await picker.getByRole('combobox', { name: 'Project', exact: true }).click()
  await screen.getByRole('option', { name: 'Second project' }).click()
  await picker.getByRole('button', { name: 'Continue to draft' }).click()
  expect(generate).toHaveBeenLastCalledWith({
    projectId: 'two',
    sources: { featureIds: [] },
  })

  await screen.getByRole('button', { name: 'Select multiple' }).click()
  const combined = screen.getByRole('button', { name: 'Generate combined draft' })
  await screen
    .getByRole('checkbox', { name: 'Select Search uses a smaller index' })
    .click()
  await expect.element(combined).toBeDisabled()
  await expect
    .element(screen.getByRole('checkbox', { name: 'Select Sync queues offline writes' }))
    .toBeDisabled()
  await screen
    .getByRole('checkbox', { name: 'Select Cache keeps repeated work local' })
    .click()
  await expect
    .element(screen.getByRole('status'))
    .toHaveTextContent('2 selected · First project')
  await combined.click()
  expect(generate).toHaveBeenLastCalledWith({
    projectId: 'one',
    sources: { opportunityIds: ['first', 'second'] },
  })
})
