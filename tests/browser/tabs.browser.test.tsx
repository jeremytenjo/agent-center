import { expect, test, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'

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
