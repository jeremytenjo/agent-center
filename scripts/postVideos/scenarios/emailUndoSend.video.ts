import { test } from '@playwright/test'

import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('undo send and outbox recovery in email', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-29-email-undo-send-and-outbox-recovery',
      fileName: 'raw-email-undo-send.mp4',
      prepare: async ({ page }) => {
        await fakeMailbox({ page, ...demoMailbox() })
        let outboxItems: Array<{
          id: string
          due: number
          seconds: number
          status: string
          label: string
        }> = []
        let savedDraft: {
          kind: 'message'
          input: Record<string, unknown>
        } | null = null

        await page.route(/\/api\/email\/(send|outbox)/, async (route) => {
          const req = route.request()
          const url = new URL(req.url())
          const path = url.pathname.replace(/^.*\/api\/email/, '')
          const body = (req.postDataJSON?.() ?? {}) as Record<string, unknown>

          if (path === '/send' && req.method() === 'POST') {
            const id = '11111111-2222-4333-8444-555555555555'
            const item = {
              id,
              due: Date.now() + 10_000,
              seconds: 10,
              status: 'pending',
              label: String(body.subject || body.to || 'Email'),
            }
            outboxItems = [item]
            savedDraft = { kind: 'message', input: body }
            return route.fulfill({ json: { queued: item } })
          }
          if (path === '/outbox' && req.method() === 'GET') {
            return route.fulfill({ json: { items: outboxItems } })
          }
          if (path === '/outbox' && req.method() === 'POST') {
            if (body.action === 'undo') {
              outboxItems = []
              return route.fulfill({
                json: {
                  draft: savedDraft ?? {
                    kind: 'message',
                    input: {
                      accountId: 'work',
                      to: 'morgan@example.com',
                      subject: 'Launch timing update',
                      body: 'Let us push the release to 2pm — forgot to attach the checklist!',
                    },
                  },
                },
              })
            }
            outboxItems = []
            return route.fulfill({ json: { ok: true } })
          }
          return route.continue()
        })
      },
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/email/work'
        })
        await page.getByText(demoThreadSubject).first().waitFor({ timeout: 20_000 })
        await page.getByLabel('Compose email').click()
        await page.getByLabel('To', { exact: true }).first().fill('morgan@example.com')
        await page.getByPlaceholder('Subject').fill('Launch timing update')
        await page
          .getByLabel('Message body')
          .fill('Let us push the release to 2pm — forgot to attach the checklist!')
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1500)

        // Beat 1: click Send — queues in the outbox and shows the top countdown toast.
        await demo.click(page.getByRole('button', { name: 'Send', exact: true }))
        const undoButton = page.getByRole('button', { name: 'Undo' }).first()
        await undoButton.waitFor({ timeout: 10_000 })
        await demo.pause(2400)

        // Beat 2: click Undo — cancels the send and reopens the message in the composer.
        await demo.click(undoButton)
        await page.getByPlaceholder('Subject').waitFor({ timeout: 10_000 })
        await demo.pause(2400)
      },
    })
  } finally {
    await launched.close()
  }
})
