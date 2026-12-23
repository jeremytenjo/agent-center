import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'

import { SourceControlPanel } from '../../src/modules/sourceControl/ui/SourceControl/SourceControlPanel'

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.removeItem('ac:source-control-width')
})

test('the source control drawer resizes from its left edge and remembers the width', async () => {
  mockApi(async ({ url }) => {
    if (!url.startsWith('/api/source-control/status')) return
    return Response.json({
      isRepo: true,
      branch: 'main',
      upstream: null,
      ahead: 0,
      behind: 0,
      files: [],
      changedFiles: 0,
      commits: [],
      remoteLink: null,
    })
  })

  const screen = await render(<SourceControlPanel open onOpenChange={() => undefined} />)
  const handle = screen.getByRole('separator', { name: 'Resize source control' })
  await expect.element(handle).toHaveAttribute('aria-valuenow', '576')
  const drawer = document.querySelector<HTMLElement>(
    '[role="dialog"][data-source-control]',
  )!
  await expect.poll(() => Math.round(drawer.getBoundingClientRect().width)).toBe(576)

  ;(handle.element() as HTMLElement).focus()
  await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
  await expect.element(handle).toHaveAttribute('aria-valuenow', '608')
  await expect.poll(() => Math.round(drawer.getBoundingClientRect().width)).toBe(608)
  expect(window.localStorage.getItem('ac:source-control-width')).toBe('608')

  await userEvent.keyboard('{Home}')
  await expect.element(handle).toHaveAttribute('aria-valuenow', '400')
})

afterEach(expectEveryRequestMocked)
