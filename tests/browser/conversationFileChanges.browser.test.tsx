import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { ConversationFileChanges } from '../../src/components/ConversationFileChanges/ConversationFileChanges'
import type { ConversationItem } from '../../src/hooks/useConversation'

const svgDiff = [
  'diff --git a/Resources/logo.svg b/Resources/logo.svg',
  '--- /dev/null',
  '+++ b/Resources/logo.svg',
  '@@ -0,0 +1 @@',
  '+<svg xmlns="http://www.w3.org/2000/svg"></svg>',
].join('\n')
const readmeDiff = [
  '--- a/README.md',
  '+++ b/README.md',
  '@@ -1 +1,2 @@',
  '+A logo',
].join('\n')

const items = [
  {
    id: 'changes-1',
    type: 'fileChange',
    status: 'completed',
    changes: [
      { path: 'README.md', kind: 'M', diff: readmeDiff },
      { path: 'Resources/logo.svg', kind: 'A', diff: svgDiff },
      { path: 'old.png', kind: 'D', diff: 'Binary files a/old.png and /dev/null differ' },
    ],
  } as ConversationItem,
]

test('a changed media file opens as the media and other files as their diff', async () => {
  const screen = await render(
    <ConversationFileChanges items={items} source={{ conversationId: 'c-1' }} />,
  )

  await screen.getByRole('button', { name: /Resources\/logo\.svg/ }).click()
  const preview = screen.getByRole('img', { name: 'Preview of Resources/logo.svg' })
  await expect.element(preview).toBeVisible()
  await expect
    .element(preview)
    .toHaveAttribute(
      'src',
      '/api/agent-conversations/c-1/files?path=Resources%2Flogo.svg',
    )
  await expect.element(screen.getByText(/xmlns/)).not.toBeInTheDocument()

  await screen.getByRole('button', { name: /README\.md/ }).click()
  await expect.element(screen.getByText(/A logo/)).toBeVisible()

  // A deleted image has nothing left to show, so it keeps its diff.
  await screen.getByRole('button', { name: /old\.png/ }).click()
  await expect.element(screen.getByText(/Binary files/)).toBeVisible()
})

test('without a workspace to read from, a media file keeps its diff', async () => {
  const screen = await render(<ConversationFileChanges items={items} />)
  await screen.getByRole('button', { name: /Resources\/logo\.svg/ }).click()
  await expect.element(screen.getByText(/xmlns/)).toBeVisible()
})
