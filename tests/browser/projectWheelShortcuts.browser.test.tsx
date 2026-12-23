import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page, userEvent } from 'vitest/browser'
import { ProjectWheelOverlay } from '../../src/modules/projectWheel/ui/ProjectWheelOverlay/ProjectWheelOverlay'
import type { ProjectWheelOpening } from '../../src/modules/projectWheel/core/projectWheelTypes'

const shortcuts = [
  { label: 'Email', id: 'open-email' },
  { label: 'Personal Assistant', id: 'open-assistant' },
  { label: 'Browser', id: 'open-browser' },
  { label: 'Settings', id: 'open-settings' },
]

afterEach(async () => {
  Reflect.deleteProperty(window, 'projectWheel')
  await page.viewport(1280, 800)
})

test('keeps the floating global shortcuts above the wheel and activates them by click or key', async () => {
  await page.viewport(1000, 800)
  let open: ((opening: ProjectWheelOpening) => void) | undefined
  const activate = vi.fn(async (_id: string) => undefined)
  Object.defineProperty(window, 'projectWheel', {
    configurable: true,
    value: {
      onOpen: (listener: typeof open) => {
        open = listener
        return () => undefined
      },
      onState: () => () => undefined,
      onCycle: () => () => undefined,
      onClose: () => () => undefined,
      activate,
      dismiss: vi.fn(),
    },
  })
  const screen = await render(<ProjectWheelOverlay />)
  const show = () =>
    open?.({
      snapshot: {
        projects: [
          {
            id: '/project',
            name: 'Project',
            windowState: 'open',
            runningAgents: 0,
            needsAttention: false,
          },
        ],
      },
      cursor: { x: 500, y: 5 },
      size: { width: 1000, height: 800 },
      holdModifiers: [],
    })
  show()
  const row = screen.getByRole('group', { name: 'Agent Center pages' })
  const wheel = screen.getByRole('menu', { name: 'Switch project' })
  await expect
    .poll(() => row.element().getBoundingClientRect().y)
    .toBeGreaterThanOrEqual(0)
  await expect
    .poll(
      () =>
        row.element().getBoundingClientRect().bottom <=
        wheel.element().getBoundingClientRect().top,
    )
    .toBe(true)
  for (const shortcut of shortcuts) {
    const button = row.getByRole('button', { name: shortcut.label, exact: true })
    await expect.element(button).toBeVisible()
    await button.click()
    await expect.poll(() => activate.mock.calls.at(-1)?.[0]).toBe(shortcut.id)
    show()
  }
  await userEvent.keyboard('e')
  await expect.poll(() => activate.mock.calls.at(-1)?.[0]).toBe('open-email')
})
