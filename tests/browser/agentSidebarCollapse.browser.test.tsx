import { beforeEach, expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { page, userEvent } from 'vitest/browser'

import { AgentRailRevealHandle } from '../../src/modules/conversations/ui/AgentRailRevealHandle/AgentRailRevealHandle'
import { useAgentRailOpen } from '../../src/modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { useAgentSidebarWidth } from '../../src/pages/AgentCenterPage/useAgentSidebarWidth/useAgentSidebarWidth'

/** A left rail with the shared resize handle, rendered only while it is open. */
function Rail() {
  const rail = useAgentRailOpen()
  const { sidebarWidth, startSidebarResize } = useAgentSidebarWidth({ side: 'left' })
  if (!rail.open)
    return (
      <>
        <p>Rail hidden</p>
        <AgentRailRevealHandle />
      </>
    )
  return (
    <aside
      aria-label='Agents'
      style={{ width: sidebarWidth }}
      className='relative h-96 shrink-0'
    >
      <div
        role='separator'
        aria-label='Resize the agent sidebar'
        onPointerDown={startSidebarResize}
        className='absolute inset-y-0 right-0 w-1.5'
      />
    </aside>
  )
}

const drag = (from: number, to: number): void => {
  const handle = document.querySelector<HTMLElement>('[role="separator"]')!
  handle.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: from }),
  )
  window.dispatchEvent(new PointerEvent('pointermove', { clientX: to }))
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: to }))
}

beforeEach(() => {
  window.localStorage.setItem('ac:agents-rail-open', '1')
  window.localStorage.setItem('ac:agent-sidebar-width', '400')
})

test('a small drag resizes the rail and keeps it at its minimum width', async () => {
  const screen = await render(<Rail />)
  drag(400, 250)
  await expect.element(screen.getByRole('complementary')).toBeVisible()
  await expect
    .poll(() => window.localStorage.getItem('ac:agent-sidebar-width'))
    .toBe('300')
})

test('dragging the rail all the way in hides it and keeps its width', async () => {
  const screen = await render(<Rail />)
  drag(400, 120)
  await expect.element(screen.getByText('Rail hidden')).toBeVisible()
  expect(window.localStorage.getItem('ac:agents-rail-open')).toBe('0')
  expect(window.localStorage.getItem('ac:agent-sidebar-width')).toBe('400')
})

test('the edge handle brings a hidden rail back', async () => {
  const screen = await render(<Rail />)
  drag(400, 120)
  await userEvent.click(screen.getByRole('button', { name: 'Show the agent sidebar' }))
  await expect.element(screen.getByRole('complementary')).toBeVisible()
  expect(window.localStorage.getItem('ac:agents-rail-open')).toBe('1')
})

test('a narrow window shrinks the rail without forgetting its saved width', async () => {
  await page.viewport(1280, 800)
  window.localStorage.setItem('ac:agent-sidebar-width', '600')
  const screen = await render(<Rail />)
  await expect.element(screen.getByRole('complementary')).toHaveStyle({ width: '600px' })
  await page.viewport(700, 800)
  await expect.element(screen.getByRole('complementary')).toHaveStyle({ width: '340px' })
  expect(window.localStorage.getItem('ac:agent-sidebar-width')).toBe('600')
  await page.viewport(1280, 800)
  await expect.element(screen.getByRole('complementary')).toHaveStyle({ width: '600px' })
})
