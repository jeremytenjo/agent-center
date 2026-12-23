import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { SWRConfig } from 'swr'
import { useState } from 'react'
import { DebugSettings } from '../../src/pages/AppSettingsPage/DebugSettings/DebugSettings'
import { debugSectionSchema, type DebugSection } from '../../src/schemas/debug.schema'
import { setApiBase } from '../../src/utils/api/api/api'

afterEach(async () => {
  vi.unstubAllGlobals()
  setApiBase('')
  await page.viewport(1280, 800)
})

const projectId = '12345678-aaaa-4bbb-8ccc-123456789000'
function Harness() {
  const [section, setSection] = useState<DebugSection>('overview')
  return (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <DebugSettings section={section} onSectionChange={setSection} />
    </SWRConfig>
  )
}

for (const target of [
  { name: 'desktop', width: 1280, height: 800, gateway: false },
  { name: 'paired phone', width: 390, height: 844, gateway: true },
]) {
  describe(target.name, () => {
    test('all sections and registered project actions use the same page', async () => {
      await page.viewport(target.width, target.height)
      setApiBase(target.gateway ? '/personal' : '')
      const calls: { path: string; method: string; body?: unknown }[] = []
      mockApi(async ({ url: input, init }) => {
        const path = new URL(input, 'http://localhost').pathname
        const method = init?.method ?? 'GET'
        calls.push({
          path,
          method,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        })
        if (path.endsWith('/debug/projects'))
          return Response.json({
            projects: [{ id: projectId, name: 'Demo', port: 5000 }],
          })
        if (method === 'POST')
          return path.endsWith(`/api/debug/project/${projectId}/action`)
            ? Response.json({ ok: true })
            : undefined
        if (!path.includes('/api/debug/')) return
        const section = debugSectionSchema.parse(path.split('/').at(-1))
        return Response.json({
          section,
          project: path.includes(projectId) ? 'Demo' : 'Current',
          sampledAt: new Date().toISOString(),
          rows: [
            {
              id: 'server-1',
              title: `${section} diagnostic`,
              fields: [{ label: 'PID', value: '123' }],
              ...(section === 'project-servers' ? { actions: ['restart-server'] } : {}),
            },
          ],
          ...(section === 'logs'
            ? {
                logs: [
                  { source: 'Server', level: 'error', message: 'Failed to bind port' },
                ],
              }
            : {}),
        })
      })
      await render(<Harness />)
      await expect.element(page.getByText('overview diagnostic')).toBeVisible()
      await expect
        .element(page.getByRole('button', { name: 'Copy diagnostics' }))
        .toBeVisible()
      await expect
        .element(page.getByRole('button', { name: 'Investigate with AI' }))
        .toBeVisible()
      await page.getByRole('combobox', { name: 'Debug project' }).click()
      await page.getByRole('option', { name: 'Demo · 5000' }).click()
      await page.getByRole('tab', { name: 'Project servers' }).click()
      await expect.element(page.getByText('project-servers diagnostic')).toBeVisible()
      await page.getByRole('button', { name: 'Restart', exact: true }).click()
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Restart', exact: true })
        .click()
      await expect
        .poll(() =>
          calls.some(
            (call) =>
              call.path ===
                `${target.gateway ? '/personal' : ''}/api/debug/project/${projectId}/action` &&
              call.method === 'POST' &&
              JSON.stringify(call.body) ===
                JSON.stringify({ action: 'restart-server', id: 'server-1' }),
          ),
        )
        .toBe(true)
      await page.getByRole('tab', { name: 'Logs', exact: true }).click()
      await expect.element(page.getByText('Failed to bind port')).toBeVisible()
      await page.getByRole('textbox', { name: 'Search logs' }).fill('other')
      await expect.element(page.getByText('No matching logs')).toBeVisible()
      for (const section of [
        'Agent processes',
        'Terminal processes',
        'Background jobs',
        'Network',
        'Database',
        'Worktrees',
        'App updates',
      ]) {
        await page.getByRole('tab', { name: section, exact: true }).click()
        await expect.element(page.getByRole('heading', { name: section })).toBeVisible()
      }
      expect(document.documentElement.scrollWidth <= window.innerWidth).toBe(true)
    })
  })
}

afterEach(expectEveryRequestMocked)
