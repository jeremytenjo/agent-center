import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'

import { AgentTypeFilterMenu } from '../../src/pages/AgentCenterPage/AgentSidebar/AgentTypeFilter/AgentTypeFilter'

const options = [
  { id: 'task', label: 'Task' },
  { id: 'content-agent', label: 'Content Agent' },
]

test('Settled is a filter option instead of a drawer', async () => {
  const onStatusChange = vi.fn()
  const screen = await render(
    <AgentTypeFilterMenu
      options={options}
      active={null}
      onSelect={() => undefined}
      status='active'
      onStatusChange={onStatusChange}
      hasSettled
    />,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Filter conversations' }))
  await expect
    .element(screen.getByRole('menuitemradio', { name: 'Active' }))
    .toHaveAttribute('aria-checked', 'true')
  await expect.element(screen.getByRole('menuitemradio', { name: 'Task' })).toBeVisible()
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'Settled' }))
  expect(onStatusChange).toHaveBeenCalledWith('settled')
})

test('the button names the applied filters and shows with only settled conversations to choose', async () => {
  const screen = await render(
    <AgentTypeFilterMenu
      options={[options[0]!]}
      active={null}
      onSelect={() => undefined}
      status='settled'
      onStatusChange={() => undefined}
      hasSettled
    />,
  )
  await userEvent.click(
    screen.getByRole('button', { name: 'Filter conversations: Settled' }),
  )
  await expect
    .element(screen.getByRole('menuitemradio', { name: 'Settled' }))
    .toHaveAttribute('aria-checked', 'true')
  await expect.element(screen.getByText('Agent type')).not.toBeInTheDocument()
})

test('no filter button when there is nothing to choose between', async () => {
  const screen = await render(
    <AgentTypeFilterMenu
      options={[options[0]!]}
      active={null}
      onSelect={() => undefined}
      status='active'
      onStatusChange={() => undefined}
      hasSettled={false}
    />,
  )
  await expect
    .element(screen.getByRole('button', { name: /Filter conversations/ }))
    .not.toBeInTheDocument()
})

test('Scheduled has its own option below the rest, even as the only type', async () => {
  const onSelect = vi.fn()
  const screen = await render(
    <AgentTypeFilterMenu
      options={[{ id: 'scheduled', label: 'Scheduled' }]}
      active={null}
      onSelect={onSelect}
      status='active'
      onStatusChange={() => undefined}
      hasSettled={false}
    />,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Filter conversations' }))
  await expect
    .element(screen.getByRole('menuitemradio', { name: 'All agents' }))
    .toHaveAttribute('aria-checked', 'true')
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'Scheduled' }))
  expect(onSelect).toHaveBeenCalledWith('scheduled')
})

test('the filter button shows a badge with the unread Scheduled runs', async () => {
  const screen = await render(
    <AgentTypeFilterMenu
      options={[{ id: 'scheduled', label: 'Scheduled' }]}
      active={null}
      onSelect={() => undefined}
      status='active'
      onStatusChange={() => undefined}
      hasSettled={false}
      scheduledUnreadCount={3}
    />,
  )
  const button = screen.getByRole('button', {
    name: 'Filter conversations, 3 unread scheduled runs',
  })
  await expect.element(button).toHaveTextContent('3')
})
