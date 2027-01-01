import { stubApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'
import { SocialAccountsSettings } from '../../src/modules/content/ui/SocialAccounts/SocialAccountsSettings'
import { SelectedConversationHeader } from '../../src/modules/conversations/ui/PersonalAssistantSidebar/PersonalAssistantSidebarParts/PersonalAssistantSidebarParts'

type Account = {
  id: string
  destination: string
  connected: boolean
  displayName: string
  username?: string
  mode: 'browser' | 'api'
  profileUrl?: string
  projectId?: string
}

const xAccount: Account = {
  id: 'x-browser-ada',
  destination: 'x',
  connected: true,
  displayName: 'Ada Lovelace',
  username: 'ada',
  mode: 'browser',
  profileUrl: 'https://x.com/ada',
}

/** Answers the all-projects publishing catalog with the current accounts. */
function stubCatalog(props: { accounts: () => Account[]; requests: unknown[] }) {
  stubApi(async ({ url, body }) => {
    if (url !== '/api/content/publishing') return
    props.requests.push(body)
    if (body.operation === 'catalog' && body.all === true)
      return Response.json({
        currentProjectId: 'project-one',
        projects: [],
        accounts: props.accounts(),
        destinations: [],
        jobs: [],
      })
  })
}

const mountSettings = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <SocialAccountsSettings />
    </SWRConfig>,
  )

afterEach(() => vi.unstubAllGlobals())
afterEach(expectEveryRequestMocked)

test('lists each connected account once, under its platform', async () => {
  const requests: unknown[] = []
  stubCatalog({
    requests,
    // Personal accounts repeat once per project; disconnected ones are not listed.
    accounts: () => [
      xAccount,
      xAccount,
      {
        id: 'youtube-api-old',
        destination: 'youtube',
        connected: false,
        displayName: 'Old channel',
        mode: 'api',
      },
    ],
  })
  const screen = await mountSettings()
  await expect.element(screen.getByText('@ada')).toBeVisible()
  expect(screen.getByText('@ada').elements()).toHaveLength(1)
  await expect.element(screen.getByText('Ada Lovelace')).toBeVisible()
  await expect
    .element(screen.getByRole('link', { name: 'Profile' }))
    .toHaveAttribute('href', 'https://x.com/ada')
  expect(screen.getByText('Old channel').elements()).toHaveLength(0)
  // Twitter (X) has an account; the other six platforms do not.
  expect(screen.getByText('No accounts added.').elements()).toHaveLength(6)
  expect(requests).toEqual([{ operation: 'catalog', all: true }])
})

test('sorts connected platforms ahead of unconnected ones', async () => {
  const requests: unknown[] = []
  stubCatalog({
    requests,
    accounts: () => [
      {
        id: 'devto-browser-ada',
        destination: 'dev-to',
        connected: true,
        displayName: 'ada',
        username: 'ada',
        mode: 'browser',
      },
      {
        id: 'discord-webhook-1',
        destination: 'discord',
        connected: true,
        displayName: 'Announcements',
        mode: 'api',
      },
    ],
  })
  const screen = await mountSettings()
  await expect.element(screen.getByText('@ada')).toBeVisible()
  const titles = Array.from(document.querySelectorAll('[data-slot="card-title"]')).map(
    (el) => el.textContent?.trim() ?? '',
  )
  expect(titles.map((t) => t.replace(/\s*(Computer use|API)$/, ''))).toEqual([
    'Dev.to',
    'Discord',
    'Twitter (X)',
    'Bluesky',
    'YouTube',
    'Instagram',
    'Facebook',
    'Reddit',
  ]) // Only the connected platforms show the connected checkmark.
  const checked = Array.from(document.querySelectorAll('[data-slot="card-title"]'))
    .filter((el) => el.querySelector('[aria-label="Connected"]'))
    .map((el) => el.textContent?.trim().replace(/\s*(Computer use|API)$/, ''))
  expect(checked).toEqual(['Dev.to', 'Discord'])
})

test('adding an account confirms it on the desktop and reloads the list', async () => {
  const accounts: Account[] = []
  const requests: unknown[] = []
  stubCatalog({ requests, accounts: () => accounts })
  const confirmPublishing = vi.fn(async () => {
    accounts.push({
      id: 'devto-browser-grace',
      destination: 'dev-to',
      connected: true,
      displayName: 'grace',
      username: 'grace',
      mode: 'browser',
    })
    return {}
  })
  vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
  const screen = await mountSettings()
  // Dev.to is the last platform card.
  const addDevTo = screen.getByRole('button', { name: 'Add account' }).nth(5)
  await expect.element(addDevTo).toBeVisible()
  const devTo = addDevTo.element().closest('[data-slot="card"]')
  expect(devTo?.textContent).toContain('Dev.to')
  await addDevTo.click()
  await screen.getByRole('button', { name: 'Computer use' }).click()
  const save = screen.getByRole('button', { name: 'Add account' }).nth(5)
  await expect.element(save).toBeDisabled()
  await screen.getByRole('textbox', { name: 'Username / handle' }).fill('  grace  ')
  await screen
    .getByRole('textbox', { name: 'Profile URL (optional)' })
    .fill(' https://dev.to/grace ')
  await save.click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing).toHaveBeenCalledWith({
    operation: 'connect-browser',
    destination: 'dev-to',
    username: 'grace',
    profileUrl: 'https://dev.to/grace',
    ownership: 'personal',
  })
  await expect.element(screen.getByText('@grace')).toBeVisible()
  await expect
    .element(screen.getByRole('textbox', { name: 'Username / handle' }))
    .not.toBeInTheDocument()
  expect(requests).toHaveLength(2)
})

test('removing an account disconnects it, and a cancelled confirmation keeps it', async () => {
  let accounts: Account[] = [xAccount]
  const requests: unknown[] = []
  stubCatalog({ requests, accounts: () => accounts })
  let cancel = true
  const confirmPublishing = vi.fn(async () => {
    if (cancel) return { cancelled: true }
    accounts = []
    return {}
  })
  vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
  const screen = await mountSettings()
  const remove = screen.getByRole('button', { name: 'Remove @ada from Twitter (X)' })
  await remove.click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing).toHaveBeenCalledWith({
    operation: 'disconnect',
    accountId: xAccount.id,
  })
  await expect.element(remove).toBeEnabled()
  expect(requests).toHaveLength(1)

  cancel = false
  await remove.click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(2)
  await expect.element(screen.getByText('@ada')).not.toBeInTheDocument()
  expect(screen.getByText('No accounts added.').elements()).toHaveLength(7)
})

test('outside the desktop app, adding an account explains where to confirm it', async () => {
  stubCatalog({ requests: [], accounts: () => [] })
  const screen = await mountSettings()
  await screen.getByRole('button', { name: 'Add account' }).first().click()
  await screen.getByRole('textbox', { name: 'Username / handle' }).fill('ada')
  await screen.getByRole('button', { name: 'Add account' }).first().click()
  await expect
    .element(
      screen.getByText(
        'Open this project in Agent Center desktop to confirm the action.',
      ),
    )
    .toBeVisible()
  // The form stays open with what the person typed.
  await expect
    .element(screen.getByRole('textbox', { name: 'Username / handle' }))
    .toHaveValue('ada')
  await screen.getByRole('button', { name: 'Cancel' }).click()
  await expect
    .element(
      screen.getByText(
        'Open this project in Agent Center desktop to confirm the action.',
      ),
    )
    .not.toBeInTheDocument()
})

test('app settings list only global accounts, not ones a project added', async () => {
  stubCatalog({
    requests: [],
    accounts: () => [
      xAccount,
      {
        id: 'devto-browser-project',
        destination: 'dev-to',
        connected: true,
        displayName: 'proj',
        username: 'proj',
        mode: 'browser',
        projectId: 'project-one',
      },
    ],
  })
  const screen = await mountSettings()
  await expect.element(screen.getByText('@ada')).toBeVisible()
  expect(screen.getByText('@proj').elements()).toHaveLength(0)
})

describe('inside a project', () => {
  const projectAccount: Account = {
    id: 'devto-browser-proj',
    destination: 'dev-to',
    connected: true,
    displayName: 'proj',
    username: 'proj',
    mode: 'browser',
    projectId: 'project-one',
  }

  function stubProjectCatalog(props: {
    accounts: () => Account[]
    selectable?: () => Account[]
    requests: unknown[]
  }) {
    stubApi(async ({ url, body }) => {
      if (url !== '/api/content/publishing') return
      props.requests.push(body)
      if (body.operation === 'catalog' && body.projectId === 'project-one')
        return Response.json({
          currentProjectId: 'project-one',
          projects: [],
          accounts: props.accounts(),
          selectableAccounts: props.selectable?.() ?? [],
          destinations: [],
          jobs: [],
        })
    })
  }

  const mountProject = () =>
    render(
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <SocialAccountsSettings projectId='project-one' />
      </SWRConfig>,
    )

  test("lists selected global accounts with a badge, and hides other projects' accounts", async () => {
    const requests: unknown[] = []
    stubProjectCatalog({
      requests,
      accounts: () => [
        xAccount,
        projectAccount,
        { ...projectAccount, id: 'other-project', username: 'other', projectId: 'two' },
      ],
    })
    const screen = await mountProject()
    await expect.element(screen.getByText('@ada')).toBeVisible()
    await expect.element(screen.getByText('Global')).toBeVisible()
    await expect
      .element(screen.getByRole('button', { name: 'Remove @ada from Twitter (X)' }))
      .toBeVisible()
    await expect
      .element(screen.getByRole('button', { name: 'Remove @proj from Dev.to' }))
      .toBeVisible()
    expect(screen.getByText('@other').elements()).toHaveLength(0)
    expect(requests).toEqual([{ operation: 'catalog', projectId: 'project-one' }])
  })

  test('global accounts are not used until the project selects one', async () => {
    let selected: Account[] = []
    stubProjectCatalog({
      requests: [],
      accounts: () => selected,
      selectable: () => (selected.length ? [] : [xAccount]),
    })
    const confirmPublishing = vi.fn(async (request: { operation: string }) => {
      selected = request.operation === 'select-for-project' ? [xAccount] : []
      return {}
    })
    vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
    const screen = await mountProject()
    const use = screen.getByRole('button', {
      name: 'Use @ada on Twitter (X) in this project',
    })
    await expect.element(use).toBeVisible()
    // Offered, not used: every platform still has no account.
    expect(screen.getByText('No accounts added.').elements()).toHaveLength(7)
    expect(screen.getByText('Global').elements()).toHaveLength(0)

    await use.click()
    await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
    expect(confirmPublishing).toHaveBeenLastCalledWith({
      operation: 'select-for-project',
      accountId: xAccount.id,
      projectId: 'project-one',
    })
    await expect.element(screen.getByText('Global')).toBeVisible()
    await expect.element(use).not.toBeInTheDocument()

    // Removing it only deselects it in this project; it is offered again.
    await screen.getByRole('button', { name: 'Remove @ada from Twitter (X)' }).click()
    await expect.poll(() => confirmPublishing.mock.calls.length).toBe(2)
    expect(confirmPublishing).toHaveBeenLastCalledWith({
      operation: 'remove-from-project',
      accountId: xAccount.id,
      projectId: 'project-one',
    })
    await expect
      .element(
        screen.getByRole('button', { name: 'Use @ada on Twitter (X) in this project' }),
      )
      .toBeVisible()
  })

  test('adding and removing an account stay in the project', async () => {
    let accounts: Account[] = []
    stubProjectCatalog({ requests: [], accounts: () => accounts })
    const confirmPublishing = vi.fn(async (request: { operation: string }) => {
      accounts = request.operation === 'remove-from-project' ? [] : [projectAccount]
      return {}
    })
    vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
    const screen = await mountProject()
    const addDevTo = screen.getByRole('button', { name: 'Add account' }).nth(5)
    await expect.element(addDevTo).toBeVisible()
    await addDevTo.click()
    await screen.getByRole('button', { name: 'Computer use' }).click()
    await screen.getByRole('textbox', { name: 'Username / handle' }).fill('proj')
    await screen.getByRole('button', { name: 'Add account' }).nth(5).click()
    await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
    expect(confirmPublishing).toHaveBeenLastCalledWith({
      operation: 'connect-browser',
      destination: 'dev-to',
      username: 'proj',
      projectId: 'project-one',
      ownership: 'project',
    })
    await screen.getByRole('button', { name: 'Remove @proj from Dev.to' }).click()
    await expect.poll(() => confirmPublishing.mock.calls.length).toBe(2)
    expect(confirmPublishing).toHaveBeenLastCalledWith({
      operation: 'remove-from-project',
      accountId: projectAccount.id,
      projectId: 'project-one',
    })
  })

  test('Bluesky defaults to API connection with handle and app password', async () => {
    let accounts: Account[] = []
    stubProjectCatalog({ requests: [], accounts: () => accounts })
    const confirmPublishing = vi.fn(async () => {
      accounts = [
        {
          id: 'acct-bsky-api',
          destination: 'bluesky',
          connected: true,
          displayName: '@ada.bsky.social',
          username: 'ada.bsky.social',
          mode: 'api',
          projectId: 'project-one',
        },
      ]
      return {}
    })
    vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
    const screen = await mountProject()
    const addBluesky = screen.getByRole('button', { name: 'Add account' }).nth(1)
    await expect.element(addBluesky).toBeVisible()
    await addBluesky.click()
    await screen.getByRole('textbox', { name: 'Bluesky handle' }).fill('ada.bsky.social')
    await screen.getByLabelText('App password').fill('abcd-efgh-ijkl-mnop')
    await screen.getByRole('button', { name: 'Connect API account' }).click()
    await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
    expect(confirmPublishing).toHaveBeenLastCalledWith({
      operation: 'connect-key',
      destination: 'bluesky',
      target: 'ada.bsky.social',
      secret: 'abcd-efgh-ijkl-mnop',
      projectId: 'project-one',
      ownership: 'project',
    })
  })

  test('Set up with Agent creates a setup-assistant conversation for API setup', async () => {
    const calls: { url: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input)
        const body = init?.body ? JSON.parse(String(init.body)) : undefined
        calls.push({ url, body })
        if (url === '/api/agent-conversations')
          return new Response(JSON.stringify({ conversation: { id: 'conv-setup-1' } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        if (url === '/api/agent-conversations/conv-setup-1/messages')
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        return new Response(
          JSON.stringify({
            projects: [],
            currentProjectId: 'project-one',
            accounts: [],
            selectableAccounts: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }),
    )
    const screen = await mountProject()
    const addDevTo = screen.getByRole('button', { name: 'Add account' }).nth(5)
    await expect.element(addDevTo).toBeVisible()
    await addDevTo.click()
    await screen.getByRole('button', { name: 'Set up with Agent' }).click()
    await expect
      .poll(() =>
        calls.some(
          (call) => call.url === '/api/agent-conversations/conv-setup-1/messages',
        ),
      )
      .toBe(true)
    const created = calls.find((call) => call.url === '/api/agent-conversations')
    expect(created?.body).toEqual({
      typeId: 'setup-assistant',
      title: 'Set up Dev.to API',
    })
    const sent = calls.find(
      (call) => call.url === '/api/agent-conversations/conv-setup-1/messages',
    )
    expect((sent?.body as { message?: string } | undefined)?.message).toContain(
      'https://dev.to/settings/extensions',
    )
  })
})

test('Set up with Agent in global settings uses scope=global and stays on the Settings page', async () => {
  window.location.hash = '#/settings/content-studio/social-accounts'
  const calls: { url: string; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url, body })
      if (url === '/api/agent-conversations?scope=global')
        return new Response(JSON.stringify({ conversation: { id: 'conv-global-1' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      if (url === '/api/agent-conversations/conv-global-1/messages?scope=global')
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      return new Response(
        JSON.stringify({ projects: [], accounts: [], selectableAccounts: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }),
  )
  const screen = await mountSettings()
  const addBluesky = screen.getByRole('button', { name: 'Add account' }).nth(1)
  await expect.element(addBluesky).toBeVisible()
  await addBluesky.click()
  await screen.getByRole('button', { name: 'Set up with Agent' }).click()
  await expect
    .poll(() =>
      calls.some(
        (call) =>
          call.url === '/api/agent-conversations/conv-global-1/messages?scope=global',
      ),
    )
    .toBe(true)
  await expect
    .poll(() => window.location.hash)
    .toBe('#/settings/content-studio/social-accounts?conversation=conv-global-1')
})

test('Set up with Agent in embedded Settings drawer inside a project window uses project scope', async () => {
  window.location.hash = '#/content-studio'
  const calls: { url: string; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url, body })
      if (url === '/api/agent-conversations')
        return new Response(JSON.stringify({ conversation: { id: 'conv-embedded-1' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      if (url === '/api/agent-conversations/conv-embedded-1/messages')
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      return new Response(
        JSON.stringify({ projects: [], accounts: [], selectableAccounts: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }),
  )
  const screen = await mountSettings()
  const addBluesky = screen.getByRole('button', { name: 'Add account' }).nth(1)
  await expect.element(addBluesky).toBeVisible()
  await addBluesky.click()
  await screen.getByRole('button', { name: 'Set up with Agent' }).click()
  await expect
    .poll(() =>
      calls.some(
        (call) => call.url === '/api/agent-conversations/conv-embedded-1/messages',
      ),
    )
    .toBe(true)
  await expect
    .poll(() => window.location.hash)
    .toBe('#/content-studio?conversation=conv-embedded-1')
})

test('SelectedConversationHeader shows the agent type name beneath the title', async () => {
  const screen = await render(
    <SelectedConversationHeader
      conversation={{
        id: 'conv-1',
        typeId: 'setup-assistant',
        typeName: 'Agent Center Assistant',
        title: 'Set up Bluesky API',
        modelId: 'default',
        effort: 'medium',
        createdAt: '2027-01-01T12:00:00.000Z',
        updatedAt: '2027-01-01T12:00:00.000Z',
        messageCount: 1,
      }}
      settling={false}
      canDelete={true}
      onBack={() => undefined}
      onDelete={() => undefined}
      onTogglePin={() => undefined}
      onToggleSettled={() => undefined}
    />,
  )
  await expect.element(screen.getByText('Set up Bluesky API')).toBeVisible()
  await expect.element(screen.getByText('Agent Center Assistant')).toBeVisible()
})

test('places API accounts before Computer use and hides Upgrade to API when API is connected', async () => {
  stubCatalog({
    requests: [],
    accounts: () => [
      {
        id: 'acct-bsky-browser',
        destination: 'bluesky',
        connected: true,
        displayName: '@jeremytenjo',
        username: 'jeremytenjo',
        mode: 'browser',
      },
      {
        id: 'acct-bsky-api',
        destination: 'bluesky',
        connected: true,
        displayName: '@jeremytenjo.bsky.social',
        username: 'jeremytenjo.bsky.social',
        mode: 'api',
      },
    ],
  })
  const screen = await mountSettings()
  await expect.element(screen.getByText('@jeremytenjo.bsky.social')).toBeVisible()
  const rows = [...document.querySelectorAll('li')].map((item) => item.textContent ?? '')
  expect(rows[0]).toContain('@jeremytenjo.bsky.social')
  expect(rows[1]).toContain('@jeremytenjo')
  await expect
    .element(screen.getByRole('button', { name: 'Upgrade to API' }))
    .not.toBeInTheDocument()
})

test('Reddit card shows configured subreddits and lets you update channels inline', async () => {
  let redditAccount: Account & { channels?: string[] } = {
    id: 'acct-reddit-1',
    destination: 'reddit',
    connected: true,
    displayName: 'u/jeremy',
    username: 'jeremy',
    mode: 'api',
    channels: ['SideProject', 'webdev'],
  }
  stubCatalog({
    requests: [],
    accounts: () => [redditAccount],
  })
  const confirmPublishing = vi.fn(async (request: { channels?: string[] }) => {
    if (request.channels) redditAccount = { ...redditAccount, channels: request.channels }
    return {}
  })
  vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
  const screen = await mountSettings()
  await expect.element(screen.getByText('r/SideProject')).toBeVisible()
  await expect.element(screen.getByText('r/webdev')).toBeVisible()
  await screen.getByRole('button', { name: 'Channels' }).click()
  await screen
    .getByRole('textbox', { name: 'Reddit channels' })
    .fill('r/SideProject, programming')
  await screen.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing).toHaveBeenCalledWith({
    operation: 'update-account-channels',
    accountId: 'acct-reddit-1',
    channels: ['SideProject', 'programming'],
  })
  await expect.element(screen.getByText('r/programming')).toBeVisible()
})
