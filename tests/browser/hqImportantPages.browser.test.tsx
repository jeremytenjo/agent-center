import { afterEach, expect, test, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { HqSidebar } from '../../src/modules/hq/ui/HqSidebar/HqSidebar'
import { HqTabTitle } from '../../src/modules/hq/ui/HqTabTitle/HqTabTitle'
import type { HqPageSummary } from '../../src/schemas/hq.schema'
import { expectEveryRequestMocked, stubApi } from './utils/stubApi'

afterEach(() => {
  vi.unstubAllGlobals()
})
afterEach(expectEveryRequestMocked)

const page = (id: string, title: string, important?: boolean): HqPageSummary => ({
  id,
  title,
  ...(important ? { important } : {}),
  children: [],
})

test('a page row marks and unmarks a page important from its context menu', async () => {
  const onSetImportant = vi.fn()
  const screen = await render(
    <div style={{ height: 480, width: 260 }}>
      <HqSidebar
        pages={[page('notes', 'Notes'), page('roadmap', 'Roadmap', true)]}
        view={{ kind: 'page', id: 'notes' }}
        onSelect={() => undefined}
        onCreate={() => undefined}
        onCreateFolder={() => undefined}
        onDelete={() => undefined}
        onAsk={() => undefined}
        onSetImportant={onSetImportant}
        onReorder={() => undefined}
      />
    </div>,
  )

  await expect.element(screen.getByLabelText('Important')).toBeVisible()

  await userEvent.click(screen.getByRole('button', { name: 'Notes' }), {
    button: 'right',
  })
  await userEvent.click(screen.getByRole('menuitem', { name: 'Mark as important' }))
  expect(onSetImportant).toHaveBeenCalledWith({ pageId: 'notes', important: true })

  await userEvent.click(screen.getByRole('button', { name: 'Roadmap Important' }), {
    button: 'right',
  })
  await userEvent.click(screen.getByRole('menuitem', { name: 'Remove important' }))
  expect(onSetImportant).toHaveBeenCalledWith({ pageId: 'roadmap', important: false })
})

test('the HQ tab shows a badge counting important pages, nested ones included', async () => {
  stubApi(async ({ url }) => {
    const path = new URL(String(url), 'http://localhost').pathname
    if (path === '/api/hq/pages')
      return Response.json({
        directory: 'hq',
        pages: [
          page('notes', 'Notes', true),
          { ...page('roadmap', 'Roadmap'), children: [page('roadmap/q1', 'Q1', true)] },
        ],
      })
    return undefined
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <HqTabTitle />
    </SWRConfig>,
  )

  await expect.element(screen.getByTitle('2 important pages')).toHaveTextContent('2')
})
