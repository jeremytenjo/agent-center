import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'

import { ConversationRow } from '../../src/modules/conversations/ui/ConversationRow/ConversationRow'

async function renderRow(props: { settling?: boolean } = {}) {
  const handlers = {
    onOpen: vi.fn(),
    onTogglePin: vi.fn(),
    onToggleSettled: vi.fn(),
    onDelete: vi.fn(),
  }
  const screen = await render(
    <ul className='w-96 p-4'>
      <ConversationRow
        title='Release notes agent'
        status='idle'
        openLabel='Release notes agent, Ready'
        {...(props.settling ? { settling: true } : {})}
        {...handlers}
      />
    </ul>,
  )
  return { screen, handlers }
}

const opacityOf = (element: Element): string => getComputedStyle(element).opacity

test('row actions stay hidden until the row is hovered', async () => {
  const { screen } = await renderRow()
  const pin = screen.getByRole('button', { name: 'Pin conversation' })
  const actions = pin.element().parentElement!
  expect(opacityOf(actions)).toBe('0')
  await userEvent.hover(
    screen.getByRole('button', { name: 'Release notes agent, Ready' }),
  )
  await expect.poll(() => opacityOf(actions)).toBe('1')
})

test('keyboard focus reveals the actions and Enter opens the row', async () => {
  const { screen, handlers } = await renderRow()
  const open = screen.getByRole('button', { name: 'Release notes agent, Ready' })
  const pin = screen.getByRole('button', { name: 'Pin conversation' })
  await userEvent.tab()
  await expect.element(open).toHaveFocus()
  await userEvent.keyboard('{Enter}')
  expect(handlers.onOpen).toHaveBeenCalledTimes(1)
  await userEvent.tab()
  await expect.element(pin).toHaveFocus()
  await expect.poll(() => opacityOf(pin.element().parentElement!)).toBe('1')
})

test('an action runs on its own without opening the conversation', async () => {
  const { screen, handlers } = await renderRow()
  await userEvent.hover(
    screen.getByRole('button', { name: 'Release notes agent, Ready' }),
  )
  await screen.getByRole('button', { name: 'Pin conversation' }).click()
  await screen.getByRole('button', { name: 'Delete conversation' }).click()
  expect(handlers.onTogglePin).toHaveBeenCalledTimes(1)
  expect(handlers.onDelete).toHaveBeenCalledTimes(1)
  expect(handlers.onOpen).not.toHaveBeenCalled()
})

test('while settling, the spinner stays visible and the button cannot be pressed', async () => {
  const { screen, handlers } = await renderRow({ settling: true })
  const settle = screen.getByRole('button', { name: 'Settle conversation' })
  await expect.element(settle).toBeDisabled()
  expect(opacityOf(settle.element().parentElement!)).toBe('1')
  await settle.click({ force: true })
  expect(handlers.onToggleSettled).not.toHaveBeenCalled()
})
