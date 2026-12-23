import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'

import { PreviewScriptPicker } from '../../src/modules/workspace/ui/PreviewScriptPicker/PreviewScriptPicker'

const scripts = [
  { name: 'build', command: 'vite build' },
  { name: 'dev', command: 'vite --port 8081' },
  { name: 'web', command: 'expo start --web' },
]

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

function stubConfigApi(props: { fail?: string } = {}) {
  const posts: unknown[] = []
  mockApi(async ({ url, init }) => {
    if (url !== '/api/project/config?workspace=main') return
    posts.push(JSON.parse(String(init?.body)))
    if (props.fail) return json({ error: { message: props.fail } }, 400)
    return json({ ok: true, file: 'agent-center.config.ts' })
  })
  return { posts }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('preselects the dev script and saves it as preview.npmScript', async () => {
  const { posts } = stubConfigApi()
  const onSaved = vi.fn()
  const screen = await render(
    <PreviewScriptPicker scripts={scripts} current={null} onSaved={onSaved} />,
  )
  const trigger = screen.getByRole('combobox', { name: 'Dev command' })
  await expect.poll(() => trigger.element().textContent).toContain('dev')
  expect(trigger.element().textContent).not.toContain('build')
  await screen.getByRole('button', { name: 'Save and start' }).click()
  await expect.poll(() => onSaved.mock.calls.length).toBe(1)
  expect(posts).toEqual([{ preview: { npmScript: 'dev' } }])
})

test('a different script can be chosen before saving', async () => {
  const { posts } = stubConfigApi()
  const onSaved = vi.fn()
  const screen = await render(
    <PreviewScriptPicker scripts={scripts} current={null} onSaved={onSaved} />,
  )
  await screen.getByRole('combobox', { name: 'Dev command' }).click()
  await screen.getByRole('option', { name: /web/ }).click()
  await screen.getByRole('button', { name: 'Save and start' }).click()
  await expect.poll(() => onSaved.mock.calls.length).toBe(1)
  expect(posts).toEqual([{ preview: { npmScript: 'web' } }])
})

test('a failed save shows the error and does not start the preview', async () => {
  stubConfigApi({ fail: 'Fix agent-center.config.ts first.' })
  const onSaved = vi.fn()
  const screen = await render(
    <PreviewScriptPicker scripts={scripts} current={null} onSaved={onSaved} />,
  )
  await screen.getByRole('button', { name: 'Save and start' }).click()
  await expect.element(screen.getByRole('alert')).toBeVisible()
  expect(screen.getByRole('alert').element().textContent).toContain(
    'Fix agent-center.config.ts first.',
  )
  expect(onSaved).not.toHaveBeenCalled()
  await expect
    .element(screen.getByRole('button', { name: 'Save and start' }))
    .toBeEnabled()
})

afterEach(expectEveryRequestMocked)
