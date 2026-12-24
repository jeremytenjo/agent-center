import { expect, test, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'

import { HqSidebar } from '../../src/modules/hq/ui/HqSidebar/HqSidebar'

const samplePages = [
  {
    id: 'notes',
    title: 'Notes',
    updatedAt: '2026-12-19T12:00:00.000Z',
    children: [],
  },
]

test('right-clicking the HQ sidebar background shows New folder and invokes onCreateFolder', async () => {
  const onCreateFolder = vi.fn()
  const onCreate = vi.fn()
  const screen = await render(
    <div style={{ height: 480, width: 260 }}>
      <HqSidebar
        pages={samplePages}
        view={{ kind: 'page', id: 'notes' }}
        onSelect={() => undefined}
        onCreate={onCreate}
        onCreateFolder={onCreateFolder}
        onDelete={() => undefined}
        onAsk={() => undefined}
        onSetImportant={() => undefined}
        onReorder={() => undefined}
      />
    </div>,
  )

  const nav = screen.getByRole('navigation', { name: 'HQ' })
  await userEvent.click(nav, { button: 'right', position: { x: 100, y: 300 } })

  const createFolder = screen.getByRole('menuitem', { name: 'New folder' })
  await expect.element(createFolder).toBeVisible()
  await userEvent.click(createFolder)
  expect(onCreateFolder).toHaveBeenCalledTimes(1)
  expect(onCreateFolder).toHaveBeenCalledWith()
})

test('right-clicking a page row opens the row context menu instead of the sidebar menu', async () => {
  const screen = await render(
    <div style={{ height: 480, width: 260 }}>
      <HqSidebar
        pages={samplePages}
        view={{ kind: 'page', id: 'notes' }}
        onSelect={() => undefined}
        onCreate={() => undefined}
        onCreateFolder={() => undefined}
        onDelete={() => undefined}
        onAsk={() => undefined}
        onSetImportant={() => undefined}
        onReorder={() => undefined}
      />
    </div>,
  )

  const row = screen.getByRole('button', { name: 'Notes' })
  await userEvent.click(row, { button: 'right' })

  await expect.element(screen.getByRole('menuitem', { name: 'Delete' })).toBeVisible()
  await expect
    .element(screen.getByRole('menuitem', { name: 'New folder' }))
    .not.toBeInTheDocument()
})

test('HQ pages can be dragged within their sibling list by pointer', async () => {
  const onReorder = vi.fn()
  const page = (id: string, title: string) => ({
    id,
    title,
    updatedAt: '2026-12-19T12:00:00.000Z',
    children: [],
  })
  const pages = [
    page('notes', 'Notes'),
    {
      ...page('folder', 'Folder'),
      isFolder: true,
      children: [page('folder/a', 'A'), page('folder/b', 'B')],
    },
    page('plans', 'Plans'),
  ]
  const screen = await render(
    <div style={{ height: 480, width: 300 }}>
      <HqSidebar
        pages={pages}
        view={{ kind: 'page', id: 'notes' }}
        onSelect={() => undefined}
        onCreate={() => undefined}
        onCreateFolder={() => undefined}
        onDelete={() => undefined}
        onAsk={() => undefined}
        onSetImportant={() => undefined}
        onReorder={onReorder}
      />
    </div>,
  )
  await screen.getByRole('button', { name: 'Expand Folder' }).click()
  const child = screen.getByRole('button', { name: 'Drag to reorder B' })
  await child.dropTo(screen.getByRole('button', { name: 'A', exact: true }), {
    steps: 12,
  })
  await expect.poll(() => onReorder.mock.calls.length).toBe(1)
  expect(onReorder).toHaveBeenLastCalledWith(['folder/b', 'folder/a'])
  await child.dropTo(screen.getByRole('button', { name: 'Plans', exact: true }), {
    steps: 12,
  })
  expect(onReorder).toHaveBeenCalledTimes(1)
})

test('HQ page drag handles reorder siblings with the keyboard', async () => {
  const onReorder = vi.fn()
  const pages = [samplePages[0], { ...samplePages[0], id: 'plans', title: 'Plans' }]
  const screen = await render(
    <div style={{ height: 480, width: 300 }}>
      <HqSidebar
        pages={pages}
        view={{ kind: 'page', id: 'notes' }}
        onSelect={() => undefined}
        onCreate={() => undefined}
        onCreateFolder={() => undefined}
        onDelete={() => undefined}
        onAsk={() => undefined}
        onSetImportant={() => undefined}
        onReorder={onReorder}
      />
    </div>,
  )
  const handle = screen.getByRole('button', { name: 'Drag to reorder Plans' })
  const element = handle.element() as HTMLElement
  element.focus()
  await expect.element(handle).toHaveFocus()
  await userEvent.keyboard('{Enter}')
  await expect.element(handle).toHaveAttribute('aria-grabbed', 'true')
  await userEvent.keyboard('{ArrowUp}')
  await expect
    .poll(() =>
      document
        .querySelector('button[aria-label="Drag to reorder Notes"]')
        ?.parentElement?.classList.contains('bg-accent/60'),
    )
    .toBe(true)
  await userEvent.keyboard('{Enter}')
  await expect.poll(() => onReorder.mock.calls.length).toBe(1)
  expect(onReorder).toHaveBeenLastCalledWith(['plans', 'notes'])
})
