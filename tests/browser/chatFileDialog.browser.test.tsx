import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { SWRConfig } from 'swr'

import { MessageText } from '../../src/modules/conversations/ui/ConversationMessage/MessageText/MessageText'
import { stubApi, expectEveryRequestMocked } from './utils/stubApi'

const root = '/Users/me/Dev/app'
// A 1×1 transparent PNG.
const png = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  ),
  (char) => char.charCodeAt(0),
)

afterEach(async () => {
  vi.unstubAllGlobals()
  await page.viewport(1280, 800)
})
afterEach(expectEveryRequestMocked)

function stubProject(props: { path: string; type: string; body: BodyInit }) {
  const media: string[] = []
  stubApi(async ({ url }) => {
    if (url === '/gateway/capabilities') return new Response('<!doctype html>')
    if (url === '/api/project/workspaces')
      return Response.json({ workspaces: [{ path: root, main: true }] })
    if (url.startsWith('/api/project/media?')) {
      media.push(new URL(url, 'http://localhost').searchParams.get('path') ?? '')
      return new Response(props.body, { headers: { 'Content-Type': props.type } })
    }
    return undefined
  })
  return { media }
}

const renderMessage = (text: string) =>
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <MessageText text={text} featureId='' agentId={null} />
    </SWRConfig>,
  )

test.each([
  { path: 'review/shot.png', type: 'image/png', role: 'img' as const },
  { path: 'review/walkthrough.webm', type: 'video/webm', role: null },
  { path: 'review/voice.mp3', type: 'audio/mpeg', role: null },
])('a phone opens a linked $type file in a modal', async ({ path, type, role }) => {
  await page.viewport(390, 844)
  const { media } = stubProject({ path, type, body: type === 'image/png' ? png : 'x' })
  const name = path.split('/').pop() ?? path
  const openFile = vi.fn()
  window.addEventListener('workspace-open-file', openFile)
  try {
    const screen = await renderMessage(`- [${name}](<${root}/${path}>)`)
    const link = screen.getByRole('link', { name })
    await expect
      .element(link)
      .toHaveAttribute('title', `Open ${path} in the browser panel`)
    await link.click()
    const dialog = screen.getByRole('dialog')
    await expect.element(dialog.getByRole('heading', { name })).toBeVisible()
    await expect.element(dialog.getByText(path)).toBeVisible()
    await expect.poll(() => media).toEqual([path])
    if (role) await expect.element(dialog.getByRole(role, { name })).toBeVisible()
    // The phone has no Browser panel to open the file in.
    expect(openFile).not.toHaveBeenCalled()
  } finally {
    window.removeEventListener('workspace-open-file', openFile)
  }
})

test('a desktop window still opens a linked file in the Browser panel', async () => {
  const path = 'review/walkthrough.webm'
  stubProject({ path, type: 'video/webm', body: 'x' })
  const openFile = vi.fn()
  window.addEventListener('workspace-open-file', openFile, { once: true })
  try {
    const screen = await renderMessage(`[video](<${root}/${path}>)`)
    const link = screen.getByRole('link', { name: 'video' })
    await expect
      .element(link)
      .toHaveAttribute('title', `Open ${path} in the browser panel`)
    await link.click()
    expect(openFile).toHaveBeenCalledWith(expect.objectContaining({ detail: { path } }))
    await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument()
  } finally {
    window.removeEventListener('workspace-open-file', openFile)
  }
})
