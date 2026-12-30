import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { EmailMessageStream } from '../../src/modules/email/ui/EmailMessageStream/EmailMessageStream'

test('input inside an email iframe releases the thread from bottom following', async () => {
  const screen = await render(
    <div style={{ height: 300, display: 'flex', flexDirection: 'column' }}>
      <EmailMessageStream
        accountId='test'
        threadId='test'
        messages={[
          {
            id: 'test',
            threadId: 'test',
            from: 'Demo <demo@example.invalid>',
            to: 'reader@example.invalid',
            subject: 'Demo',
            date: '2026-12-30T12:00:00Z',
            snippet: 'Demo',
            body: 'Demo',
            html: '<div style="height:900px">Newsletter</div>',
            labelIds: [],
            attachments: [],
          },
        ]}
        loading={false}
        error={null}
        onOpenAttachment={() => {}}
      />
    </div>,
  )
  const stream = screen.container.querySelector<HTMLElement>('.overflow-y-auto')!
  stream.style.overflowAnchor = 'none'
  const iframe = screen.container.querySelector('iframe')!
  await expect
    .poll(() => iframe.contentDocument?.body.textContent)
    .toContain('Newsletter')
  await expect.poll(() => stream.scrollHeight > 800).toBe(true)
  await new Promise((resolve) => setTimeout(resolve, 100))
  iframe.contentDocument!.dispatchEvent(
    new WheelEvent('wheel', { deltaY: -500, bubbles: true }),
  )
  stream.scrollTop = 100
  await new Promise((resolve) => setTimeout(resolve, 50))
  const filler = document.createElement('div')
  filler.style.height = '600px'
  stream.firstElementChild!.append(filler)
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(stream.scrollTop).toBe(100)
})
