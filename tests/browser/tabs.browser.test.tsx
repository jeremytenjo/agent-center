import { expect, test, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'

import {
  PanelTabList,
  PanelTabTrigger,
} from '../../src/modules/workspace/ui/PanelTab/PanelTab'
import { Tabs, TabsList, TabsTrigger } from '../../src/components/ui/tabs'

test('pill tabs move the shared highlight on keyboard selection', async () => {
  const onValueChange = vi.fn()
  const screen = await render(
    <Tabs defaultValue='first' onValueChange={onValueChange}>
      <TabsList variant='pill' aria-label='Views'>
        <TabsTrigger value='first'>First</TabsTrigger>
        <TabsTrigger value='second' asChild>
          <button type='button'>Second view</button>
        </TabsTrigger>
      </TabsList>
    </Tabs>,
  )

  const first = screen.getByRole('tab', { name: 'First' })
  const second = screen.getByRole('tab', { name: 'Second view' })
  const indicator = '[data-slot="tabs-indicator"]'
  expect(first.element().querySelector(indicator)).not.toBeNull()

  const transforms: string[] = []
  const observer = new MutationObserver((records) => {
    records.forEach(({ target }) => {
      if (target instanceof HTMLElement && target.matches(indicator)) {
        transforms.push(target.style.transform)
      }
    })
  })
  observer.observe(screen.getByRole('tablist').element(), {
    subtree: true,
    attributes: true,
    attributeFilter: ['style'],
  })

  try {
    await first.click()
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(second).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => second.element().querySelector(indicator)).not.toBeNull()
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith('second')
    await expect
      .poll(() => transforms.some((transform) => transform.startsWith('translate')))
      .toBe(true)
  } finally {
    observer.disconnect()
  }
})

test('animated panel tabs slide the selected background between options', async () => {
  const screen = await render(
    <Tabs defaultValue='table'>
      <PanelTabList animated aria-label='Layout'>
        <PanelTabTrigger value='table'>Table</PanelTabTrigger>
        <PanelTabTrigger value='board'>Board</PanelTabTrigger>
      </PanelTabList>
    </Tabs>,
  )

  const list = screen.getByRole('tablist')
  const table = screen.getByRole('tab', { name: 'Table' })
  const board = screen.getByRole('tab', { name: 'Board' })
  const indicator = '[data-slot="tabs-indicator"]'
  await expect.element(list).toHaveAttribute('data-variant', 'default')
  await expect.element(list).toHaveAttribute('data-animated', '')
  expect(table.element().querySelector(indicator)).not.toBeNull()

  await board.click()
  await expect.element(board).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => board.element().querySelector(indicator)).not.toBeNull()
  expect(table.element().querySelector(indicator)).toBeNull()
})

test('default tabs stay static unless they opt into animation', async () => {
  const screen = await render(
    <Tabs defaultValue='first'>
      <TabsList aria-label='Static'>
        <TabsTrigger value='first'>First</TabsTrigger>
      </TabsList>
    </Tabs>,
  )

  expect(screen.getByRole('tablist').element().hasAttribute('data-animated')).toBe(false)
  expect(
    screen
      .getByRole('tab', { name: 'First' })
      .element()
      .querySelector('[data-slot="tabs-indicator"]'),
  ).toBeNull()
})
