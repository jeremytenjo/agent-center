import { stubApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { SWRConfig } from 'swr'
import { SocialAccountsSettings } from '../../src/modules/content/ui/SocialAccounts/SocialAccountsSettings'

type Account = {
  id: string
  destination: string
  connected: boolean
  displayName: string
  username?: string
  mode: 'browser' | 'api'
  profileUrl?: string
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
  // Twitter (X) has an account; the other four platforms do not.
  expect(screen.getByText('No accounts added.').elements()).toHaveLength(4)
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
    'YouTube',
    'Instagram',
    'Facebook',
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
  const addDevTo = screen.getByRole('button', { name: 'Add account' }).nth(4)
  await expect.element(addDevTo).toBeVisible()
  const devTo = addDevTo.element().closest('[data-slot="card"]')
  expect(devTo?.textContent).toContain('Dev.to')
  const card = page.elementLocator(devTo as HTMLElement)
  await addDevTo.click()
  const save = card.getByRole('button', { name: 'Add account' })
  await expect.element(save).toBeDisabled()
  await card.getByRole('textbox', { name: 'Username / handle' }).fill('  grace  ')
  await card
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
    .element(card.getByRole('textbox', { name: 'Username / handle' }))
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
  expect(screen.getByText('No accounts added.').elements()).toHaveLength(5)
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
