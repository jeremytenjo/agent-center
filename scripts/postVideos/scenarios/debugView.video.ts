import { test } from '@playwright/test'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'
test('inspect a project server', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-20-one-place-to-debug-agent-center',
      fileName: 'debug-projects.mp4',
      prepare: async ({ page }) => {
        await page.route('**/api/debug/**', async (route) => {
          const path = new URL(route.request().url()).pathname
          const section = path.split('/').at(-1)
          if (section === 'projects')
            return route.fulfill({
              json: { projects: [{ id: 'docs', name: 'docs-site', port: 4312 }] },
            })
          const docs = path.includes('/docs/')
          const project = docs ? 'docs-site' : 'storefront'
          const rows =
            section === 'overview'
              ? [
                  {
                    id: 'projects',
                    title: 'Project servers',
                    status: 'Online',
                    tone: 'good',
                    fields: [
                      { label: 'Project', value: project },
                      { label: 'Port', value: docs ? '4312' : '4311' },
                    ],
                  },
                  {
                    id: 'jobs',
                    title: 'Background jobs',
                    status: 'Ready',
                    tone: 'good',
                    fields: [{ label: 'Scheduled', value: '3' }],
                  },
                ]
              : [
                  {
                    id: 'web',
                    title: project + ' · web',
                    status: 'Running',
                    tone: 'good',
                    fields: [
                      { label: 'Port', value: docs ? '5174' : '5173' },
                      { label: 'Response time', value: docs ? '18 ms' : '24 ms' },
                    ],
                    actions: ['restart-server', 'stop-server'],
                  },
                  {
                    id: 'api',
                    title: project + ' · api',
                    status: 'Stopped',
                    fields: [{ label: 'Port', value: '8080' }],
                    actions: ['start-server'],
                  },
                ]
          await route.fulfill({
            json: { section, project, sampledAt: new Date().toISOString(), rows },
          })
        })
      },
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/settings/debug/overview'
        })
        await page.getByLabel('Debug project').waitFor()
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(2100)
        await demo.click(page.getByRole('tab', { name: 'Project servers' }))
        await demo.pause(2100)
        await demo.click(page.getByLabel('Debug project'))
        await demo.pause(950)
        await demo.click(page.getByRole('option', { name: /docs-site/ }))
        await demo.pause(2000)
        await demo.moveTo(page.getByRole('button', { name: 'Restart', exact: true }))
        await demo.pause(1500)
        await demo.moveTo(page.getByRole('button', { name: 'Start', exact: true }))
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
  }
})
