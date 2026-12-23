import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'

import { EmailThreadView } from '../../src/modules/email/ui/EmailThreadView/EmailThreadView'
import { stubEmailThread } from './stubEmailThread'

afterEach(() => vi.unstubAllGlobals())

// Minimal 1x1 transparent PNG.
const pngBytes = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  ),
  (char) => char.charCodeAt(0),
)

test('an image attachment shows a thumbnail that previews the file with a download button, like the phone app', async () => {
  const requests: string[] = []
  mockApi(async ({ url: path }) => {
    if (!path.startsWith('/api/email/threads/thread-1/messages/message-1/attachments/0?'))
      return
    requests.push(path)
    return new Response(pngBytes, {
      headers: { 'content-type': 'application/octet-stream' },
    })
  })
  const screen = await render(
    <div className='flex h-[600px] w-[800px] flex-col'>
      <EmailThreadView
        accountId='account-1'
        threadId='thread-1'
        thread={stubEmailThread({
          summary: {
            id: 'thread-1',
            subject: 'Your receipt',
            from: 'Billing <billing@example.com>',
            to: 'me@example.com',
            snippet: 'Receipt attached',
            date: '2026-12-20T00:24:00.000Z',
            messageCount: 1,
            unread: false,
            starred: false,
            labelIds: [],
          },
          messages: [
            {
              id: 'message-1',
              threadId: 'thread-1',
              from: 'Billing <billing@example.com>',
              to: 'me@example.com',
              subject: 'Your receipt',
              date: '2026-12-20T00:24:00.000Z',
              snippet: 'Receipt attached',
              body: 'Receipt attached',
              labelIds: [],
              attachments: [
                { filename: 'receipt.png', mimeType: 'image/png', size: 40_960 },
                { filename: 'terms.pdf', mimeType: 'application/pdf', size: 2_048 },
              ],
            },
          ],
        })}
        replyFocusTrigger={0}
      />
    </div>,
  )

  // Images show a thumbnail; other files keep the name-and-size chip.
  const thumbnail = screen.getByRole('button', { name: 'Preview receipt.png' })
  const thumbnailImage = thumbnail.getByRole('img', { name: 'receipt.png' })
  await expect.element(thumbnailImage).toBeVisible()
  await expect
    .poll(() => (thumbnailImage.element() as HTMLImageElement).naturalWidth)
    .toBe(1)
  await expect
    .element(
      screen.getByRole('button', { name: 'Preview terms.pdf' }).getByText('terms.pdf'),
    )
    .toBeVisible()

  await thumbnail.click()
  const dialog = screen.getByRole('dialog', { name: 'receipt.png' })
  await expect.element(dialog).toBeVisible()
  await expect.element(dialog.getByText('40 KB')).toBeVisible()
  await expect.element(dialog.getByRole('img', { name: 'receipt.png' })).toBeVisible()
  await expect.element(dialog.getByRole('button', { name: 'Download' })).toBeEnabled()
  expect(new Set(requests)).toEqual(
    new Set([
      '/api/email/threads/thread-1/messages/message-1/attachments/0?accountId=account-1',
    ]),
  )
})

afterEach(expectEveryRequestMocked)
