import { stubApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'
import { PortfolioSettings } from '../../src/modules/content/ui/SocialAccounts/PortfolioSettings'

type Account = {
  id: string
  destination: string
  connected: boolean
  displayName: string
  mode: 'local'
  path: string
  profileUrl: string
  projectId?: string
}

const globalPortfolio: Account = {
  id: 'portfolio-global',
  destination: 'portfolio',
  connected: true,
  displayName: 'global.example.com',
  mode: 'local',
  path: '/sites/global',
  profileUrl: 'https://global.example.com',
}
const projectPortfolio: Account = {
  ...globalPortfolio,
  id: 'portfolio-project',
  displayName: 'project.example.com',
  path: '/sites/project',
  profileUrl: 'https://project.example.com',
  projectId: 'project-one',
}

function stubCatalog(props: {
  accounts: () => Account[]
  selectable?: () => Account[]
  requests: unknown[]
}) {
  stubApi(async ({ url, body }) => {
    if (url !== '/api/content/publishing') return
    props.requests.push(body)
    if (body.operation === 'catalog')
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

const mount = (projectId?: string) =>
  render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <PortfolioSettings projectId={projectId} />
    </SWRConfig>,
  )

afterEach(() => vi.unstubAllGlobals())
afterEach(expectEveryRequestMocked)

test('app settings show the global portfolio, not a project one', async () => {
  const requests: unknown[] = []
  stubCatalog({ requests, accounts: () => [projectPortfolio, globalPortfolio] })
  const screen = await mount()
  await expect.element(screen.getByText('global.example.com')).toBeVisible()
  expect(screen.getByText('project.example.com').elements()).toHaveLength(0)
  expect(screen.getByText('Global').elements()).toHaveLength(0)
  expect(requests).toEqual([{ operation: 'catalog', all: true }])
})

test('in a project, the global portfolio is badged and changes stay in the project', async () => {
  let accounts: Account[] = [globalPortfolio]
  const requests: unknown[] = []
  stubCatalog({ requests, accounts: () => accounts })
  const confirmPublishing = vi.fn(async (request: { operation: string }) => {
    accounts = request.operation === 'connect-portfolio' ? [projectPortfolio] : []
    return {}
  })
  const choosePublishingFolder = vi.fn(async () => '/sites/project')
  vi.stubGlobal('agentCenterDesktop', { confirmPublishing, choosePublishingFolder })
  const screen = await mount('project-one')
  await expect.element(screen.getByText('global.example.com')).toBeVisible()
  await expect.element(screen.getByText('Global')).toBeVisible()
  expect(requests).toEqual([{ operation: 'catalog', projectId: 'project-one' }])

  await screen.getByRole('button', { name: 'Change folder' }).click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing).toHaveBeenLastCalledWith({
    operation: 'connect-portfolio',
    path: '/sites/project',
    projectId: 'project-one',
    ownership: 'project',
  })
  await expect.element(screen.getByText('project.example.com')).toBeVisible()
  expect(screen.getByText('Global').elements()).toHaveLength(0)

  await screen.getByRole('button', { name: 'Unlink' }).click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(2)
  expect(confirmPublishing).toHaveBeenLastCalledWith({
    operation: 'remove-from-project',
    accountId: projectPortfolio.id,
    projectId: 'project-one',
  })
  await expect.element(screen.getByText('No portfolio linked')).toBeVisible()
})

test('a project that unlinked the global portfolio can use it again', async () => {
  let unlinked = true
  const requests: unknown[] = []
  stubCatalog({
    requests,
    accounts: () => (unlinked ? [] : [globalPortfolio]),
    selectable: () => (unlinked ? [globalPortfolio] : []),
  })
  const confirmPublishing = vi.fn(async () => {
    unlinked = false
    return {}
  })
  vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
  const screen = await mount('project-one')
  await expect.element(screen.getByText('Global portfolio unlinked here')).toBeVisible()

  await screen.getByRole('button', { name: 'Use global portfolio' }).click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing).toHaveBeenLastCalledWith({
    operation: 'select-for-project',
    accountId: globalPortfolio.id,
    projectId: 'project-one',
  })
  await expect.element(screen.getByText('global.example.com')).toBeVisible()
  await expect.element(screen.getByText('Global')).toBeVisible()
})
