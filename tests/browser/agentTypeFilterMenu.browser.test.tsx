import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'

import { AgentTypeFilterMenu } from '../../src/pages/AgentCenterPage/AgentSidebar/AgentTypeFilter/AgentTypeFilter'
import { ScheduledAgentsButton } from '../../src/pages/AgentCenterPage/AgentSidebar/ScheduledAgentsButton/ScheduledAgentsButton'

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

test('Scheduled is not a filter option', async () => {
  const screen = await render(
    <AgentTypeFilterMenu
      options={[...options, { id: 'scheduled', label: 'Scheduled' }]}
      active={null}
      onSelect={() => undefined}
      status='active'
      onStatusChange={() => undefined}
      hasSettled={false}
    />,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Filter conversations' }))
  await expect.element(screen.getByRole('menuitemradio', { name: 'Task' })).toBeVisible()
  await expect
    .element(screen.getByRole('menuitemradio', { name: 'Scheduled' }))
    .not.toBeInTheDocument()
})

test('the Scheduled button toggles the Scheduled view and shows unread runs', async () => {
  const onToggle = vi.fn()
  const screen = await render(
    <ScheduledAgentsButton
      pressed={false}
      onToggle={onToggle}
      count={2}
      unreadCount={3}
    />,
  )
  const button = screen.getByRole('button', {
    name: 'Scheduled agents, 2 conversations, 3 unread runs',
  })
  await expect.element(button).toHaveAttribute('aria-pressed', 'false')
  await expect.element(button).toHaveTextContent('3')
  await userEvent.click(button)
  expect(onToggle).toHaveBeenCalledOnce()
})

test('the Scheduled button shows a running badge while scheduled runs work', async () => {
  const screen = await render(
    <ScheduledAgentsButton
      pressed={false}
      onToggle={() => {}}
      count={3}
      unreadCount={1}
      runningCount={2}
    />,
  )
  await expect
    .element(
      screen.getByRole('button', {
        name: 'Scheduled agents, 3 conversations, 2 running, 1 unread run',
      }),
    )
    .toBeVisible()
  await expect
    .element(screen.getByTestId('scheduled-running-badge'))
    .toHaveTextContent('2')
  await expect
    .element(screen.getByTestId('scheduled-unread-badge'))
    .toHaveTextContent('1')
})
