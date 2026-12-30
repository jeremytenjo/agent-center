import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { EmailMessageBody } from '../../src/modules/email/ui/EmailMessageBody/EmailMessageBody'
import { EmailThreadView } from '../../src/modules/email/ui/EmailThreadView/EmailThreadView'
import { stubEmailThread } from './stubEmailThread'

test('expands email iframe height immediately even when an external tracker blocks iframe load', async () => {
  // 10.255.255.1 is non-routable so the image request hangs and delays iframe `load`.
  const html = [
    '<table width="100%"><tr><td>',
    '<div style="height: 620px;">Tall newsletter body</div>',
    '<img src="http://10.255.255.1/pixel.gif" width="1" height="1" alt="" />',
    '</td></tr></table>',
  ].join('')

  const screen = await render(<EmailMessageBody html={html} title='Newsletter' />)
  const iframe = screen.getByTitle('Newsletter').element() as HTMLIFrameElement

  await expect
    .poll(() => Number.parseInt(iframe.style.height, 10), { timeout: 5000 })
    .toBeGreaterThanOrEqual(620)
})

test('resizes iframe when the email html prop changes to a shorter message', async () => {
  const tallHtml =
    '<table><tr><td><div style="height: 500px;">First email</div></td></tr></table>'
  const shortHtml =
    '<table><tr><td><div style="height: 120px;">Second email</div></td></tr></table>'

  const screen = await render(<EmailMessageBody html={tallHtml} title='Dynamic email' />)
  const iframe = screen.getByTitle('Dynamic email').element() as HTMLIFrameElement

  await expect
    .poll(() => Number.parseInt(iframe.style.height, 10), { timeout: 5000 })
    .toBeGreaterThanOrEqual(500)

  await screen.rerender(<EmailMessageBody html={shortHtml} title='Dynamic email' />)

  await expect
    .poll(() => Number.parseInt(iframe.style.height, 10), { timeout: 5000 })
    .toBeLessThan(300)
})

test('opening a tall email thread inside an overflow-hidden shell does not scroll ancestor containers', async () => {
  const tallHtml =
    '<table><tr><td><div style="height: 1200px;">Very tall email</div></td></tr></table>'

  const screen = await render(
    <div
      data-testid='shell'
      style={{
        height: '480px',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <div style={{ height: '40px', flexShrink: 0 }}>Header</div>
      <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <EmailThreadView
          accountId='acct-1'
          threadId='thr-1'
          thread={stubEmailThread({
            summary: {
              id: 'thr-1',
              subject: 'Google Verification Code',
              from: 'Google <noreply@accounts.google.com>',
              snippet: '544781',
              date: '2026-12-19T12:00:00Z',
              unread: false,
              starred: false,
              messageCount: 1,
            },
            messages: [
              {
                id: 'msg-1',
                threadId: 'thr-1',
                from: 'Google <noreply@accounts.google.com>',
                to: 'user@gmail.com',
                subject: 'Google Verification Code',
                date: '2026-12-19T12:00:00Z',
                snippet: '544781',
                body: '544781',
                html: tallHtml,
                labelIds: ['INBOX'],
                attachments: [],
              },
            ],
          })}
          replyFocusTrigger={0}
        />
      </div>
    </div>,
  )

  const shell = screen.getByTestId('shell').element() as HTMLDivElement
  const iframe = screen.getByTitle('Email from Google').element() as HTMLIFrameElement

  await expect
    .poll(() => Number.parseInt(iframe.style.height, 10), { timeout: 5000 })
    .toBeGreaterThanOrEqual(1200)

  expect(shell.scrollTop).toBe(0)
})

test('viewport-height email layouts settle instead of feeding frame growth', async () => {
  const screen = await render(
    <EmailMessageBody
      html='<table style="height:100vh"><tr><td>Short newsletter</td></tr></table>'
      title='Viewport email'
    />,
  )
  const iframe = screen.getByTitle('Viewport email').element() as HTMLIFrameElement
  await expect
    .poll(() => iframe.contentDocument?.body.textContent)
    .toContain('Short newsletter')
  await new Promise((resolve) => setTimeout(resolve, 150))
  const height = Number.parseInt(iframe.style.height, 10)
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(Number.parseInt(iframe.style.height, 10)).toBe(height)
  expect(height).toBeLessThan(200)
})
