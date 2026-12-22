import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'

import { ConversationFileChanges } from '../../src/modules/conversations/ui/ConversationFileChanges/ConversationFileChanges'
import type { ConversationItem } from '../../src/modules/conversations/lib/useConversation/useConversation'

const items = [
  {
    id: 'changes-1',
    type: 'fileChange',
    status: 'completed',
    changes: [
      { path: 'README.md', kind: 'M', diff: '--- a/README.md\n+++ b/README.md\n+A logo' },
      { path: 'Resources/logo.svg', kind: 'A', diff: '+<svg></svg>' },
    ],
  } as ConversationItem,
]

test('a changed file opens in Source control instead of expanding its diff', async () => {
  const onOpen = vi.fn()
  const screen = await render(<ConversationFileChanges items={items} onOpen={onOpen} />)

  await screen
    .getByRole('button', { name: 'Open Resources/logo.svg in Source control' })
    .click()
  expect(onOpen).toHaveBeenLastCalledWith('Resources/logo.svg')
  await expect.element(screen.getByText('<svg></svg>')).not.toBeInTheDocument()

  await screen.getByRole('button', { name: 'View changes' }).click()
  expect(onOpen).toHaveBeenLastCalledWith()
})

test('without Source control the card lists the files without actions', async () => {
  const screen = await render(<ConversationFileChanges items={items} />)
  await expect.element(screen.getByText('README.md')).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'View changes' }))
    .not.toBeInTheDocument()
  await expect
    .element(screen.getByRole('button', { name: /Open README\.md/ }))
    .not.toBeInTheDocument()
})
