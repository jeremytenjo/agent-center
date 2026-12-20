import { expect, test } from '@playwright/test'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchApp } from '../fixtures/launchApp/launchApp'

/** Exercise the real desktop bridge while replacing the OS share menu. */
test('shares a conversation attachment through the macOS sharing menu', async () => {
  test.skip(process.platform !== 'darwin', 'The desktop share menu is a macOS API.')
  const { launched } = await launchApp()
  try {
    await launched.app.evaluate(({ ShareMenu }) => {
      const shared = { count: 0 }
      Object.assign(globalThis, { attachmentShareTest: shared })
      ShareMenu.prototype.popup = () => {
        shared.count += 1
      }
    })
    const window = launched.window
    const summary = {
      id: 'thread-1',
      subject: 'Attachments',
      snippet: 'Documents',
      from: 'Sender <sender@example.com>',
      to: 'me@example.com',
      date: 'Fri, 18 Dec 2026 12:00:00 +0000',
      messageCount: 1,
      unread: false,
      starred: false,
      labelIds: ['INBOX'],
    }
    await window.route('**/api/email/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path.endsWith('/accounts'))
        return route.fulfill({
          json: {
            accounts: [
              {
                id: 'work',
                label: 'Work',
                email: 'me@example.com',
                mode: 'oauth',
                connectedAt: '2026-12-18T10:00:00.000Z',
              },
            ],
            detectedClis: [],
          },
        })
      if (path.endsWith('/threads'))
        return route.fulfill({ json: { threads: [summary] } })
      if (path.endsWith('/threads/thread-1'))
        return route.fulfill({
          json: {
            messages: [
              {
                id: 'message-1',
                threadId: 'thread-1',
                from: summary.from,
                to: summary.to,
                date: summary.date,
                subject: summary.subject,
                snippet: summary.snippet,
                body: 'Documents',
                labelIds: ['INBOX'],
                attachments: [{ filename: 'notes.txt', mimeType: 'text/plain', size: 5 }],
              },
            ],
          },
        })
      if (path.endsWith('/attachments/0'))
        return route.fulfill({ body: 'notes', contentType: 'application/octet-stream' })
      if (path.endsWith('/contact-photos')) return route.fulfill({ json: { emails: [] } })
      if (path.endsWith('/contacts'))
        return route.fulfill({ json: { contacts: [], status: 'ok' } })
      return route.fulfill({ json: {} })
    })
    await window.evaluate(() => {
      location.hash = '#/email/work?thread=thread-1'
    })
    await window.getByRole('button', { name: 'Attachments', exact: true }).click()
    const dialog = window.getByRole('dialog', { name: 'Attachments' })
    const share = dialog.getByRole('button', { name: 'Share notes.txt' })
    await expect(share).toBeEnabled()
    await share.click()
    await expect
      .poll(() =>
        launched.app.evaluate(
          () =>
            (globalThis as unknown as { attachmentShareTest: { count: number } })
              .attachmentShareTest.count,
        ),
      )
      .toBe(1)
    const directory = join(
      await launched.app.evaluate(({ app }) => app.getPath('userData')),
      'shared-files',
    )
    const copies = await readdir(directory)
    expect(copies).toHaveLength(1)
    expect(await readFile(join(directory, copies[0], 'notes.txt'), 'utf8')).toBe('notes')
  } finally {
    await launched.close()
  }
})
