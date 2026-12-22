import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { DockviewReact, themeDark } from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import { WebsitePanel } from '../../src/pages/WorkspacePage/WebsitePanel/WebsitePanel'
import {
  subscribePreviewTerminalRun,
  takePreviewTerminalRun,
} from '../../src/modules/workspace/lib/previewTerminalRun/previewTerminalRun'

vi.mock(
  '../../src/utils/project/useProjectConfigFileChange/useProjectConfigFileChange',
  () => ({
    useProjectConfigFileChange: () => {},
  }),
)

afterEach(() => {
  takePreviewTerminalRun({ workspaceId: 'main' })
  vi.unstubAllGlobals()
})

test('an idle preview waits for an explicit run and shows errors from that run', async () => {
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
  await expect.element(screen.getByText('Dev server not running')).toBeVisible()
  reportFailure('The previous terminal session is no longer running.')
  await expect.element(screen.getByText('Dev server not running')).toBeVisible()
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

  // The terminal can report a failure synchronously when a new run is requested.
  const unsubscribe = subscribePreviewTerminalRun(() => {
    window.dispatchEvent(
      new CustomEvent('workspace-preview-dev-result', {
        detail: {
          workspaceId: 'main',
          success: false,
          message: 'Immediate terminal failure',
        },
      }),
    )
  })
  try {
    await screen.getByRole('button', { name: 'Run dev command' }).click()
    await expect.element(screen.getByText('Immediate terminal failure')).toBeVisible()
  } finally {
    unsubscribe()
  }
})

test('the idle preview offers every npm script and saves the chosen command as default', async () => {
  let defaultScript = 'dev'
  let failSave = true
  const savedScripts: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = new URL(input, location.origin).pathname
      if (path === '/api/project/config') {
        if (init?.method === 'POST') {
          if (failSave)
            return Response.json(
              { error: { message: 'Could not save default' } },
              { status: 400 },
            )
          defaultScript = JSON.parse(String(init.body)).preview.npmScript
          savedScripts.push(defaultScript)
          return Response.json({ ok: true, file: 'agent-center.config.ts' })
        }
        return Response.json({
          config: { preview: { npmScript: defaultScript } },
          diagnostics: [],
        })
      }
      if (path === '/api/project/npm-scripts')
        return Response.json({
          scripts: [
            { name: 'dev', command: 'vite' },
            { name: 'web', command: 'expo start --web' },
            { name: 'build', command: 'vite build' },
          ],
        })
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
  await expect.element(screen.getByText('Dev server not running')).toBeVisible()
  const menu = screen.getByRole('button', { name: 'Choose dev command' })
  await menu.click()
  await expect
    .element(screen.getByRole('option', { name: /npm run dev/ }))
    .toHaveAttribute('aria-checked', 'true')
  await expect
    .element(screen.getByRole('option', { name: /npm run build/ }))
    .toBeVisible()
  await screen.getByRole('combobox', { name: 'Filter commands' }).fill('web')
  await expect
    .element(screen.getByRole('option', { name: /npm run build/ }))
    .not.toBeInTheDocument()
  await screen.getByRole('option', { name: /npm run web/ }).click()
  await expect
    .element(
      screen.getByRole('log', { name: 'Development server status' }).getByRole('alert'),
    )
    .toHaveTextContent('Could not save default')
  expect(takePreviewTerminalRun({ workspaceId: 'main' }).request).toBeNull()

  failSave = false
  await menu.click()
  await screen.getByRole('option', { name: /npm run web/ }).click()
  await expect
    .element(screen.getByText('Starting the Main development server…'))
    .toBeVisible()
  expect(savedScripts).toEqual(['web'])
  expect(takePreviewTerminalRun({ workspaceId: 'main' }).request).toMatchObject({
    script: 'web',
    command: 'npm run web',
    replaceScript: 'dev',
  })
  window.dispatchEvent(
    new CustomEvent('workspace-preview-dev-result', {
      detail: {
        workspaceId: 'main',
        success: false,
        message: 'Unable to start terminal',
      },
    }),
  )
  await expect.element(screen.getByText('npm run web failed')).toBeVisible()
  await menu.click()
  await expect
    .element(screen.getByRole('option', { name: /npm run web/ }))
    .toHaveAttribute('aria-checked', 'true')
  await userEvent.keyboard('{Escape}')
  await screen.getByRole('button', { name: 'Run dev command' }).click()
  await expect
    .element(screen.getByText('Starting the Main development server…'))
    .toBeVisible()
  expect(takePreviewTerminalRun({ workspaceId: 'main' }).request?.command).toBe(
    'npm run web',
  )
  expect(savedScripts).toEqual(['web'])
})
