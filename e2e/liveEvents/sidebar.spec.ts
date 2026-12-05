import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { createAgentConversation } from '../../src/core/agents/agentConversations/agentConversations'
import { connectClaude } from '../fixtures/connectClaude/connectClaude'
import { launchApp } from '../fixtures/launchApp/launchApp'

test('the sidebar updates after an external conversation rename', async () => {
  const { launched } = await launchApp()
  try {
    const page = launched.window
    await connectClaude({ launched })
    await page.reload()
    const back = page.getByRole('button', { name: 'Back to agent conversations' })
    const search = page.getByRole('searchbox', { name: 'Search conversations' })
    await expect(back.or(search).first()).toBeVisible()
    if (await back.isVisible()) await back.click()
    const created = await createAgentConversation({
      root: launched.project.root,
      input: { typeId: 'task', title: 'Before external rename' },
    })
    const list = page.getByRole('list', { name: 'Conversations' })
    await expect(list.getByText('Before external rename')).toBeVisible()
    const file = join(
      launched.project.root,
      '.agent-center',
      'conversations',
      created.id + '.json',
    )
    const conversation = JSON.parse(await readFile(file, 'utf8'))
    conversation.title = 'After external rename'
    await writeFile(file, JSON.stringify(conversation))
    await expect(list.getByText('After external rename')).toBeVisible({ timeout: 5000 })
  } finally {
    await launched.close()
  }
})
