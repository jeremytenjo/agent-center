import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'

import { AgentApprovalCard } from '../../src/modules/conversations/ui/AgentInteractionCards/AgentInteractionCards'

test('an MCP confirmation shows what the server asks, with accept and decline', async () => {
  const onRespond = vi.fn()
  const screen = await render(
    <AgentApprovalCard
      approval={{
        id: '999',
        kind: 'mcp',
        title: 'Roblox Studio needs your confirmation',
        server: 'Roblox Studio',
        reason: 'Allow the assistant to edit Storm Battle?',
      }}
      busy={null}
      error={null}
      onRespond={onRespond}
    />,
  )
  await expect.element(screen.getByText('Confirm what Roblox Studio asks?')).toBeVisible()
  await expect
    .element(screen.getByText('Allow the assistant to edit Storm Battle?'))
    .toBeVisible()
  expect(screen.getByRole('button', { name: 'Always allow' }).elements()).toHaveLength(0)
  await screen.getByRole('button', { name: 'Accept' }).click()
  expect(onRespond).toHaveBeenCalledWith('accept')
  await screen.getByRole('button', { name: 'Decline' }).click()
  expect(onRespond).toHaveBeenLastCalledWith('decline')
})

test('an MCP request to open a page links to it', async () => {
  const screen = await render(
    <AgentApprovalCard
      approval={{
        id: '1000',
        kind: 'mcp',
        title: 'Figma needs your confirmation',
        server: 'Figma',
        reason: 'Sign in to Figma to continue.',
        url: 'https://example.com/sign-in',
      }}
      busy={null}
      error={null}
      onRespond={() => undefined}
    />,
  )
  await expect
    .element(screen.getByRole('link', { name: 'Open page' }))
    .toHaveAttribute('href', 'https://example.com/sign-in')
  await expect.element(screen.getByRole('button', { name: 'Done' })).toBeVisible()
  // The workspace Browser panel takes the page instead of the system browser.
  const opened: string[] = []
  const onOpen = (event: Event): void => {
    opened.push((event as CustomEvent<{ url: string }>).detail.url)
    event.preventDefault()
  }
  window.addEventListener('workspace-open-browser-url', onOpen)
  try {
    await screen.getByRole('link', { name: 'Open page' }).click()
    expect(opened).toEqual(['https://example.com/sign-in'])
  } finally {
    window.removeEventListener('workspace-open-browser-url', onOpen)
  }
})
