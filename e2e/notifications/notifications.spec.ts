import { expect, test, type Page } from '@playwright/test'

import {
  listNotifications,
  setNotificationsArchived,
  upsertNotifications,
} from '../../src/core/agents/notifications/notifications'
import { connectClaude } from '../fixtures/connectClaude/connectClaude'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

/**
 * The title bar bell end to end: the project's notification store, the desktop
 * host's notification worker and IPC, and the popover in the project window.
 */
test.describe('notifications inbox', () => {
  let launched: LaunchedApp

  const bell = (window: Page) =>
    window.getByRole('button', { name: /^Open notifications/ }).first()
  const panel = (window: Page) => window.getByRole('dialog', { name: 'Notifications' })

  /** Opens the panel (which syncs every project) unless it is already open. */
  const openPanel = async (window: Page): Promise<void> => {
    if (await panel(window).isVisible()) return
    await bell(window).click()
    await expect(panel(window)).toBeVisible()
  }
  const closePanel = async (window: Page): Promise<void> => {
    if (!(await panel(window).isVisible())) return
    await window.keyboard.press('Escape')
    await expect(panel(window)).toBeHidden()
  }

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
    // Connecting a provider is its own flow; these tests start once Claude is connected.
    await connectClaude({ launched })
    await launched.window.reload()
    await expect(bell(launched.window)).toBeVisible()
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test.afterEach(async () => {
    await closePanel(launched.window)
  })

  test('a finished feature agent turn lands in the inbox and opens its agent', async () => {
    const window = launched.window
    const featureId = launched.project.featureId
    const created = await launched.api<{ activeAgentId: string }>({
      path: `/api/features/${featureId}/chat-agents`,
      body: { name: 'Notifier' },
    })
    const agentId = created.activeAgentId
    await launched.api({
      path: `/api/features/${featureId}/chat-agents/${agentId}/messages`,
      body: { message: 'Write the release notes' },
    })
    await expect
      .poll(async () =>
        (await launched.claudeTurns()).some((turn) =>
          turn.input.includes('Write the release notes'),
        ),
      )
      .toBe(true)

    // Opening the panel asks the host to sync, so reopen until the turn has settled.
    const row = panel(window).getByRole('button', { name: /^Notifier finished its turn/ })
    await expect(async () => {
      await closePanel(window)
      await openPanel(window)
      await expect(row).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 60_000 })
    await expect(row).toContainText('Agent activity')
    await expect(row).toContainText('it is done and ready for your review.')
    await expect(bell(window)).toHaveAccessibleName(/Open notifications, \d+ unread/)

    await row.click()
    await expect(panel(window)).toBeHidden()
    await expect
      .poll(() => new URL(window.url()).hash)
      .toContain(`agentFeature=${featureId}`)
    expect(new URL(window.url()).hash).toContain(`agent=${agentId}`)
  })

  test('archive, restore, and archive all persist to the project store', async () => {
    const window = launched.window
    const root = launched.project.root
    const featureId = launched.project.featureId
    // Clear anything earlier tests produced so the counts below are exact.
    await setNotificationsArchived({ root, scope: { kind: 'global' }, archived: true })

    const mergeTitle = 'In-thread project onboarding is ready to merge'
    await upsertNotifications({
      root,
      notifications: [
        {
          kind: 'merge-review',
          featureId,
          title: mergeTitle,
          body: 'Its verified work is waiting for your approval. Approve the merge to put it on main.',
          dedupeKey: `e2e-merge-review:${featureId}`,
        },
        {
          kind: 'agent-activity',
          featureId,
          title: 'Reviewer hit an error',
          body: 'Sample Feature: The agent stopped with an error.',
          dedupeKey: `e2e-agent-error:${featureId}`,
        },
      ],
    })

    await openPanel(window)
    await expect(bell(window)).toHaveAccessibleName('Open notifications, 2 unread')
    await expect(bell(window)).toHaveText('2')
    await expect(panel(window).getByRole('button', { name: /^Inbox/ })).toHaveText(
      /Inbox\s*2/,
    )
    const merge = panel(window).getByRole('button', {
      name: new RegExp(`^${mergeTitle}`),
    })
    await expect(merge).toContainText('Approve the merge to put it on main.')
    await expect(merge).toContainText('Merge review')
    await expect(merge).toContainText('Just now')
    const list = panel(window).getByRole('list', { name: 'All projects notifications' })
    await expect(list.getByRole('listitem')).toHaveCount(2)

    // Archive one.
    await panel(window)
      .getByRole('button', { name: `Archive ${mergeTitle}` })
      .click()
    await expect(merge).toBeHidden()
    await expect(bell(window)).toHaveAccessibleName('Open notifications, 1 unread')
    await expect
      .poll(async () => {
        const view = await listNotifications({
          root,
          scope: { kind: 'global' },
          includeArchived: true,
        })
        return view.notifications.find((item) => item.title === mergeTitle)?.archivedAt
      })
      .toBeTruthy()

    // It is under Archived, and restoring returns it to the inbox.
    await panel(window).getByRole('button', { name: 'Archived', exact: true }).click()
    await panel(window)
      .getByRole('button', { name: `Restore ${mergeTitle}` })
      .click()
    await expect(bell(window)).toHaveAccessibleName('Open notifications, 2 unread')
    await panel(window)
      .getByRole('button', { name: /^Inbox/ })
      .click()
    await expect(merge).toBeVisible()

    // Read all clears the badge but keeps the entries in the inbox.
    await panel(window).getByRole('button', { name: 'Read all' }).click()
    await expect(bell(window)).toHaveAccessibleName('Open notifications')
    await expect(merge).toBeVisible()

    // Archive all asks first; cancelling keeps the inbox.
    await panel(window).getByRole('button', { name: 'Archive all' }).click()
    const confirm = window.getByRole('alertdialog', {
      name: 'Archive all notifications?',
    })
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(confirm).toBeHidden()
    await expect(merge).toBeVisible()

    // Confirming empties the inbox and the store.
    await panel(window).getByRole('button', { name: 'Archive all' }).click()
    await confirm.getByRole('button', { name: 'Archive all' }).click()
    await expect(panel(window).getByText('No notifications in this view.')).toBeVisible()
    await expect(bell(window)).toHaveAccessibleName('Open notifications')
    const stored = await listNotifications({ root, scope: { kind: 'global' } })
    expect(stored.unreadCount).toBe(0)

    // The archive survives a reload: the host reads it back from disk.
    await closePanel(window)
    await window.reload()
    await expect(bell(window)).toHaveAccessibleName('Open notifications')
    // Right after a load something dismisses the popover, so retry until it stays open.
    await expect(async () => {
      await openPanel(window)
      await panel(window)
        .getByRole('button', { name: 'Archived', exact: true })
        .click({ timeout: 2_000 })
      await expect(
        panel(window).getByRole('button', { name: `Restore ${mergeTitle}` }),
      ).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
  })
})
