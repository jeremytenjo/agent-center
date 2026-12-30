import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { MessageText } from '../../src/modules/conversations/ui/ConversationMessage/MessageText/MessageText'
import { stubApi, expectEveryRequestMocked } from './utils/stubApi'

afterEach(() => vi.unstubAllGlobals())
afterEach(expectEveryRequestMocked)

const renderMessage = (text: string) => {
  stubApi(async ({ url }) => {
    if (url === '/gateway/capabilities') return new Response('<!doctype html>')
    if (url === '/api/project/workspaces') return Response.json({ workspaces: [] })
    return undefined
  })
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <MessageText text={text} featureId='' agentId={null} />
    </SWRConfig>,
  )
}

test('inline code holding a web URL opens it in the Browser panel', async () => {
  const url = 'https://www.roblox.com/games/start?placeId=139267879983314'
  const openUrl = vi.fn((event: Event) => event.preventDefault())
  window.addEventListener('workspace-open-browser-url', openUrl)
  try {
    const screen = await renderMessage(`- Web link: \`${url}\``)
    const link = screen.getByRole('link', { name: url })
    await expect.element(link).toHaveAttribute('href', url)
    expect(link.element().querySelector('code')?.textContent).toBe(url)
    await link.click()
    expect(openUrl).toHaveBeenCalledWith(expect.objectContaining({ detail: { url } }))
  } finally {
    window.removeEventListener('workspace-open-browser-url', openUrl)
  }
})

test('inline code inside a link and non-web code stay as written', async () => {
  const screen = await renderMessage(
    '[`https://example.com/a`](https://example.com/b) and `roblox://start` and `npm run check`',
  )
  const links = screen.container.querySelectorAll('a')
  expect(links).toHaveLength(1)
  expect(links[0]?.getAttribute('href')).toBe('https://example.com/b')
  expect(links[0]?.querySelector('a')).toBeNull()
  await expect.element(screen.getByText('roblox://start')).toBeVisible()
})
