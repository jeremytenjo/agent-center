import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'
import { stubApi, expectEveryRequestMocked } from './utils/stubApi'
import { DailySchedulingSettings } from '../../src/modules/content/ui/SocialAccounts/DailySchedulingSettings/DailySchedulingSettings'

const defaults = {
  enabled: false,
  postingTimes: ['09:00', '13:00'],
  generationTime: '07:00',
  timeZone: 'America/Toronto',
}
afterEach(() => {
  expectEveryRequestMocked()
  vi.unstubAllGlobals()
})
test('project edits save only overrides and reset removes them', async () => {
  let overrides: Record<string, unknown> = {}
  const confirmPublishing = vi.fn(async (request) => {
    overrides = request.settings
    return {}
  })
  vi.stubGlobal('agentCenterDesktop', { confirmPublishing })
  stubApi(({ body }) =>
    body.operation === 'scheduling-settings'
      ? Response.json({
          defaults,
          overrides,
          effective: { ...defaults, ...overrides },
          nextAt: null,
          lastRun: null,
        })
      : undefined,
  )
  const mount = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <DailySchedulingSettings projectId='project-one' />
    </SWRConfig>,
  )
  await expect
    .element(mount.getByRole('spinbutton', { name: 'Posts per day' }))
    .toHaveValue(2)
  await mount.getByRole('textbox', { name: 'Time zone' }).fill('Europe/London')
  await mount.getByRole('button', { name: 'Save routine' }).click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(1)
  expect(confirmPublishing.mock.calls[0]![0]).toEqual({
    operation: 'set-scheduling-settings',
    projectId: 'project-one',
    settings: { timeZone: 'Europe/London' },
  })
  await expect.element(mount.getByRole('button', { name: 'Save routine' })).toBeDisabled()
  await mount.getByRole('button', { name: 'Reset all to global defaults' }).click()
  await mount.getByRole('button', { name: 'Save routine' }).click()
  await expect.poll(() => confirmPublishing.mock.calls.length).toBe(2)
  expect(confirmPublishing.mock.calls[1]![0].settings).toEqual({})
})

test('a phone without the desktop bridge saves the routine directly', async () => {
  let saved: Record<string, unknown> | undefined
  stubApi(({ body }) => {
    if (body.operation === 'scheduling-settings')
      return Response.json({
        defaults,
        overrides: saved ?? {},
        effective: { ...defaults, ...saved },
        nextAt: null,
        lastRun: null,
      })
    if (body.operation === 'set-scheduling-settings') {
      saved = body.settings
      return Response.json({ defaults, overrides: saved, effective: defaults })
    }
    return undefined
  })
  const mount = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <DailySchedulingSettings projectId='project-one' />
    </SWRConfig>,
  )
  const toggle = mount.getByRole('switch', { name: 'Daily automation' })
  await expect.element(toggle).toBeEnabled()
  await toggle.click()
  await mount.getByRole('button', { name: 'Save routine' }).click()
  await expect.poll(() => saved).toEqual({ enabled: true })
  await expect.element(toggle).toBeChecked()
})
