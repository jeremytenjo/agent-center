import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { DockviewReact, themeDark } from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import { WebsitePanel } from '../../src/pages/WorkspacePage/WebsitePanel/WebsitePanel'
import { takePreviewTerminalRun } from '../../src/lib/previewTerminalRun'

vi.mock('../../src/hooks/useProjectConfigFileChange/useProjectConfigFileChange', () => ({
  useProjectConfigFileChange: () => {},
}))

afterEach(() => {
  takePreviewTerminalRun({ workspaceId: 'main' })
  vi.unstubAllGlobals()
})

test('a stopped preview waits for an explicit run and shows errors from that run', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const path = new URL(input, location.origin).pathname
      if (path === '/api/project/config')
        return Response.json({
          config: { preview: { command: 'npx', args: ['next', 'dev', '-p', '{port}'] } },
          diagnostics: [],
        })
      if (path === '/api/project/npm-scripts') return Response.json({ scripts: [] })
      if (path === '/api/project/preview-port')
        return Response.json({
          port: 3001,
          listening: false,
          owner: null,
          sameProject: false,
          freePort: null,
        })
      throw new Error(`Unexpected request: ${path}`)
    }),
  )
  const screen = await render(
    <div style={{ width: 800, height: 500 }}>
      <DockviewReact
        theme={themeDark}
        components={{ website: WebsitePanel }}
        onReady={({ api }) =>
          api.addPanel({
            id: 'main',
            component: 'website',
            title: 'Main',
            params: { project: true, url: 'http://127.0.0.1:3001' },
          })
        }
      />
    </div>,
  )
  const reportFailure = (message: string) =>
    window.dispatchEvent(
      new CustomEvent('workspace-preview-dev-result', {
        detail: { workspaceId: 'main', success: false, message },
      }),
    )
  await expect.element(screen.getByText('Dev server stopped')).toBeVisible()
  reportFailure('The previous terminal session is no longer running.')
  await expect.element(screen.getByText('Dev server stopped')).toBeVisible()
  await expect
    .element(screen.getByText('The previous terminal session is no longer running.'))
    .not.toBeInTheDocument()
  expect(takePreviewTerminalRun({ workspaceId: 'main' }).request).toBeNull()

  await screen.getByRole('button', { name: 'Run dev command' }).click()
  await expect
    .element(screen.getByText('Starting the Main development server…'))
    .toBeVisible()
  expect(takePreviewTerminalRun({ workspaceId: 'main' }).request?.command).toBe(
    'npx next dev -p 3001',
  )
  reportFailure('Unable to start terminal')
  await expect.element(screen.getByText('npx next dev -p 3001 failed')).toBeVisible()
  await expect.element(screen.getByText('Unable to start terminal')).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'Run dev command' }))
    .toBeEnabled()
})
