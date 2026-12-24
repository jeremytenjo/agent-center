import { stubApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'
import { DiscordSettings } from '../../src/modules/content/ui/SocialAccounts/DiscordSettings/DiscordSettings'

type Account = {
  id: string
  destination: string
  connected: boolean
  displayName: string
  projectId?: string
  mode?: 'api'
  profileUrl?: string
}

const WEBHOOK_URL =
  'https://discord.com/api/webhooks/112233445566778899/' + 'a'.repeat(68)

/** Answers this project's publishing catalog with the current accounts. */
function stubCatalog(props: { accounts: () => Account[]; requests: unknown[] }) {
  stubApi(async ({ url, body }) => {
    if (url !== '/api/content/publishing') return
    props.requests.push(body)
    if (body.operation === 'catalog' && body.projectId === 'project-one')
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
      <DiscordSettings projectId='project-one' />
    </SWRConfig>,
  )

afterEach(() => vi.unstubAllGlobals())
afterEach(expectEveryRequestMocked)

test('connects a channel webhook for this project from the settings dialog', async () => {
  const accounts: Account[] = [
    // Another project's channel never shows here.
    {
      id: 'other',
      destination: 'discord',
      connected: true,
      displayName: 'Other server',
      projectId: 'project-two',
    },
  ]
  const requests: unknown[] = []
  stubCatalog({ requests, accounts: () => accounts })
  const confirmPublishing = vi.fn(async () => {
    accounts.push({
      id: 'announcements',
      destination: 'discord',
      connected: true,
      displayName: 'Announcements',
      projectId: 'project-one',
      mode: 'api',
      profileUrl: 'https://discord.com/channels/1/2',
    })
    return {}
  })
  vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
  const screen = await mountSettings()
  await expect.element(screen.getByText('No channel connected.')).toBeVisible()
  expect(screen.getByText('Other server').elements()).toHaveLength(0)

  await screen.getByRole('button', { name: 'Settings' }).click()
  const connect = screen.getByRole('button', { name: 'Connect channel' })
  await expect.element(connect).toBeDisabled()
  const input = screen.getByLabelText('Channel webhook URL')
  await input.fill('https://example.com/not-a-webhook')
  await expect.element(connect).toBeDisabled()
  await input.fill(' ' + WEBHOOK_URL + ' ')
  await connect.click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing).toHaveBeenCalledWith({
    operation: 'connect-key',
    projectId: 'project-one',
    destination: 'discord',
    secret: WEBHOOK_URL,
    ownership: 'project',
  })
  await expect
    .element(screen.getByRole('button', { name: 'Remove Announcements from Discord' }))
    .toBeVisible()
  await expect.element(input).toHaveValue('')
  expect(requests).toHaveLength(2)
})

test('removing a channel disconnects it', async () => {
  let accounts: Account[] = [
    {
      id: '6f1d1c1e-5b8a-4f43-9d55-2d1f1f0a7b10',
      destination: 'discord',
      connected: true,
      displayName: 'Announcements',
      projectId: 'project-one',
    },
  ]
  const requests: unknown[] = []
  stubCatalog({ requests, accounts: () => accounts })
  const confirmPublishing = vi.fn(async () => {
    accounts = []
    return {}
  })
  vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
  const screen = await mountSettings()
  await expect.element(screen.getByText('Announcements')).toBeVisible()
  await screen.getByRole('button', { name: 'Settings' }).click()
  await screen.getByRole('button', { name: 'Remove Announcements from Discord' }).click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing).toHaveBeenCalledWith({
    operation: 'disconnect',
    projectId: 'project-one',
    accountId: '6f1d1c1e-5b8a-4f43-9d55-2d1f1f0a7b10',
  })
  await expect.element(screen.getByText('No channel connected.')).toBeVisible()
})

test('in app settings, lists every project’s channels and connects to the chosen project', async () => {
  const requests: unknown[] = []
  const accounts: Account[] = [
    {
      id: 'site-news',
      destination: 'discord',
      connected: true,
      displayName: 'News',
      projectId: 'project-two',
    },
  ]
  stubApi(async ({ url, body }) => {
    if (url !== '/api/content/publishing') return
    requests.push(body)
    if (body.operation === 'catalog' && body.all === true)
      return Response.json({
        currentProjectId: 'project-one',
        projects: [
          { projectId: 'project-one', name: 'Agent Center' },
          { projectId: 'project-two', name: 'Website' },
        ],
        accounts,
        destinations: [],
        jobs: [],
      })
  })
  const confirmPublishing = vi.fn(async () => ({}))
  vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <DiscordSettings />
    </SWRConfig>,
  )
  await expect.element(screen.getByText('News')).toBeVisible()
  await expect.element(screen.getByText('Website')).toBeVisible()
  await screen.getByRole('button', { name: 'Settings' }).click()
  await expect
    .element(screen.getByRole('combobox', { name: 'Project' }))
    .toHaveTextContent('Agent Center')
  await screen.getByLabelText('Channel webhook URL').fill(WEBHOOK_URL)
  await screen.getByRole('button', { name: 'Connect channel' }).click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing).toHaveBeenCalledWith({
    operation: 'connect-key',
    projectId: 'project-one',
    destination: 'discord',
    secret: WEBHOOK_URL,
    ownership: 'project',
  })
  expect(requests[0]).toEqual({ operation: 'catalog', all: true })
})
