import { afterEach, expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'

import { TooltipProvider } from '../../src/components/ui/tooltip'
import { PostPublishButton } from '../../src/modules/content/ui/ContentStudio/PostPublishButton/PostPublishButton'
import { expectEveryRequestMocked, stubApi } from './utils/stubApi'

afterEach(expectEveryRequestMocked)

const catalog = {
  destinations: [
    { id: 'x', label: 'X', mode: 'manual', capabilities: ['images'] },
    { id: 'linkedin', label: 'LinkedIn', mode: 'manual', capabilities: ['images'] },
  ],
  accounts: [
    {
      id: 'acc-x',
      destination: 'x',
      displayName: 'Jeremy',
      username: 'jeremy',
      connected: true,
      mode: 'manual',
    },
    {
      id: 'acc-li',
      destination: 'linkedin',
      displayName: 'Jeremy Tenjo',
      connected: true,
      mode: 'manual',
    },
    {
      id: 'acc-off',
      destination: 'mastodon',
      displayName: 'Disconnected',
      connected: false,
      mode: 'manual',
    },
  ],
  jobs: [],
}

test('opens publish menu with all options checked, disables Publish when none checked, and sends only checked options', async () => {
  let postedMessage = ''
  const catalogRequests: unknown[] = []
  stubApi(({ url, method, body }) => {
    if (method === 'POST' && url.endsWith('/api/content/publishing')) {
      catalogRequests.push(body)
      return Response.json(catalog)
    }
    if (method === 'POST' && url.endsWith('/api/content')) {
      return Response.json({ conversation: { id: 'conv-post-1' } })
    }
    if (
      method === 'POST' &&
      url.endsWith('/api/agent-conversations/conv-post-1/messages')
    ) {
      postedMessage = String(body.message ?? '')
      return Response.json({ ok: true })
    }
    return undefined
  })

  const screen = await render(
    <TooltipProvider>
      <PostPublishButton
        reference={{ projectId: 'proj-1', id: 'post-1' }}
        title='Search Google from the command bar'
        path='content/posts/search-google/index.md'
        dirty={false}
        disabled={false}
      />
    </TooltipProvider>,
  )

  const trigger = screen.getByRole('button', { name: 'Publish' })
  await userEvent.click(trigger)

  const xCheckbox = screen.getByRole('checkbox', { name: /X/ })
  await expect.element(xCheckbox).toBeVisible()
  // The menu lists only what this project may use, not every project's accounts.
  expect(catalogRequests).toEqual([
    expect.objectContaining({ operation: 'catalog', projectId: 'proj-1' }),
  ])
  expect(catalogRequests[0]).not.toHaveProperty('all')
  const liCheckbox = screen.getByRole('checkbox', { name: /LinkedIn/ })
  await expect.element(xCheckbox).toBeChecked()
  await expect.element(liCheckbox).toBeChecked()

  // The second Publish button inside the menu starts enabled.
  const menuPublish = screen.getByRole('button', { name: 'Publish' }).nth(1)
  await expect.element(menuPublish).toBeEnabled()

  // Uncheck all options -> second Publish button becomes disabled.
  await userEvent.click(xCheckbox)
  await userEvent.click(liCheckbox)
  await expect.element(xCheckbox).not.toBeChecked()
  await expect.element(liCheckbox).not.toBeChecked()
  await expect.element(menuPublish).toBeDisabled()

  // Check only LinkedIn -> enabled, and sends only LinkedIn.
  await userEvent.click(liCheckbox)
  await expect.element(menuPublish).toBeEnabled()
  await userEvent.click(menuPublish)

  await expect.poll(() => postedMessage).toContain('linkedin: Jeremy Tenjo')
  expect(postedMessage).not.toContain('@jeremy')
})
