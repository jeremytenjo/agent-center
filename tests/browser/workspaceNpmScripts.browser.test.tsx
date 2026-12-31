import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { WorkspaceNpmScripts } from '../../src/modules/workspace/ui/WorkspaceNpmScripts/WorkspaceNpmScripts'
import { stubApi } from './utils/stubApi'

const scripts = [
  { name: 'app:build', command: './scripts/build-app.sh' },
  { name: 'app:install', command: './scripts/build-app.sh --install' },
  { name: 'build', command: './scripts/build-app.sh' },
  { name: 'reinstall', command: './scripts/build-app.sh --install' },
]

function stubScriptsApi() {
  stubApi(async ({ url }) => {
    if (url !== '/api/project/npm-scripts?workspace=main') return
    return new Response(JSON.stringify({ scripts }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

test('shows recently selected npm scripts first and preselects the top script', async () => {
  stubScriptsApi()
  const onRun = vi.fn()
  const first = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <WorkspaceNpmScripts runOnSelect onRun={onRun} />
    </SWRConfig>,
  )

  const reinstallButton = first.getByRole('button', { name: /^reinstall\./ })
  await expect.element(reinstallButton).toBeVisible()
  await reinstallButton.click()
  expect(onRun).toHaveBeenCalledTimes(1)
  await first.unmount()

  const second = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <WorkspaceNpmScripts runOnSelect onRun={onRun} />
    </SWRConfig>,
  )

  await expect.element(second.getByRole('button', { name: /^reinstall\./ })).toBeVisible()
  const items = second.container.querySelectorAll(
    'ul[aria-label="NPM scripts"] > li:not([role="presentation"])',
  )
  expect(items.length).toBe(4)
  // The recent script sits under a Recent label, the rest under Other scripts.
  const labels = [
    ...second.container.querySelectorAll(
      'ul[aria-label="NPM scripts"] > li[role="presentation"]',
    ),
  ].map((item) => item.textContent)
  expect(labels).toEqual(['Recent', 'Other scripts'])
  expect(items[0]?.textContent).toContain('reinstall')
  expect(items[0]?.querySelector('button[aria-current="true"]')).not.toBeNull()
})

test('shows no group labels before any script is pinned or run', async () => {
  stubScriptsApi()
  const view = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <WorkspaceNpmScripts />
    </SWRConfig>,
  )
  await expect.element(view.getByRole('button', { name: /^app:build\./ })).toBeVisible()
  expect(
    view.container.querySelectorAll(
      'ul[aria-label="NPM scripts"] > li[role="presentation"]',
    ).length,
  ).toBe(0)
})
