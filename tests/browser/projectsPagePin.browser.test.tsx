import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'

import { ProjectsPage } from '../../src/pages/ProjectsPage/ProjectsPage'

const projects = [
  { name: 'alpha', path: '/work/alpha', available: true, pinned: true },
  { name: 'beta', path: '/work/beta', available: true, pinned: false },
]

beforeEach(() => {
  mockApi(async ({ url }) => {
    if (!['/api/agent-models', '/api/health'].includes(url)) return
    return Response.json({ root: '/work/alpha', models: [] })
  })
  ;(window as unknown as { agentCenterDesktop: unknown }).agentCenterDesktop = {
    listProjects: async () => ({ projects }),
    setProjectPinned: async () => undefined,
    openProject: async () => undefined,
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete (window as unknown as { agentCenterDesktop?: unknown }).agentCenterDesktop
})

const opacityOf = (element: Element): string => getComputedStyle(element).opacity

test('an unpinned card shows its pin only on hover; a pinned card keeps its pin', async () => {
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <ProjectsPage onCurrentProject={() => undefined} />
    </SWRConfig>,
  )
  const pinBeta = screen.getByRole('button', { name: 'Pin beta' })
  const unpinAlpha = screen.getByRole('button', { name: 'Unpin alpha' })
  await expect.element(pinBeta).toBeInTheDocument()
  // Opacity transitions, so wait for it to settle rather than reading it once.
  await expect.poll(() => opacityOf(pinBeta.element())).toBe('0')
  await expect.poll(() => opacityOf(unpinAlpha.element())).toBe('1')

  await userEvent.hover(screen.getByRole('button', { name: 'Open beta' }))
  await expect.poll(() => opacityOf(pinBeta.element())).toBe('1')
})

afterEach(expectEveryRequestMocked)
