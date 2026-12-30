import { test } from '@playwright/test'

import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('Gmail-backed Drafts tab in email', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-29-gmail-backed-drafts-tab-in-email',
      fileName: 'raw-email-drafts-tab.mp4',
      prepare: async ({ page }) => {
        await fakeMailbox({ page, ...demoMailbox() })
        const drafts: Array<{
          draftId: string
          threadId: string
          to: string
          cc?: string
          bcc?: string
          subject: string
          body: string
          date: string
        }> = [
          {
            draftId: 'draft-existing-1',
            threadId: 'thread-draft-existing-1',
            to: 'riley@example.com',
            subject: 'Onboarding copy notes',
            body: 'Here are the updated headings for the welcome flow.',
            date: 'Mon, 28 Dec 2026 16:10:00 -0500',
          },
        ]

        await page.route(/\/api\/email\//, async (route) => {
          const req = route.request()
          const url = new URL(req.url())
          const path = url.pathname.replace(/^.*\/api\/email/, '')
          const body = (req.postDataJSON?.() ?? {}) as Record<string, unknown>

          if (path === '/threads' && url.searchParams.get('folder') === 'drafts') {
            return route.fulfill({
              json: {
                threads: drafts.map((d) => ({
                  id: d.threadId,
                  subject: d.subject || '(no subject)',
                  snippet: d.body.slice(0, 120),
                  from: d.to || 'Draft',
                  to: d.to,
                  date: d.date,
                  messageCount: 1,
                  unread: false,
                  starred: false,
                  labelIds: ['DRAFT'],
                })),
              },
            })
          }
          if (path === '/drafts' && req.method() === 'POST') {
            const existing = drafts.find((d) => d.draftId === body.draftId)
            if (existing) {
              existing.to = String(body.to ?? '')
              existing.subject = String(body.subject ?? '')
              existing.body = String(body.body ?? '')
              return route.fulfill({ json: { draftId: existing.draftId } })
            }
            const draftId = `draft-${drafts.length + 1}`
            drafts.unshift({
              draftId,
              threadId: `thread-${draftId}`,
              to: String(body.to ?? ''),
              subject: String(body.subject ?? ''),
              body: String(body.body ?? ''),
              date: new Date().toUTCString(),
            })
            return route.fulfill({ json: { draftId } })
          }
          const draftMatch = /^\/threads\/([^/]+)\/draft$/.exec(path)
          if (draftMatch && req.method() === 'GET') {
            const found = drafts.find((d) => d.threadId === draftMatch[1])
            if (!found)
              return route.fulfill({ status: 404, json: { error: 'Not found' } })
            return route.fulfill({
              json: {
                draftId: found.draftId,
                to: found.to,
                cc: found.cc ?? '',
                bcc: found.bcc ?? '',
                subject: found.subject,
                body: found.body,
                attachments: [],
              },
            })
          }
          return route.fallback()
        })
      },
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/email/work'
        })
        await page.getByText(demoThreadSubject).first().waitFor({ timeout: 20_000 })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1200)

        // Beat 1: compose a new email and click Save draft.
        await demo.click(page.getByLabel('Compose email'))
        await demo.click(page.getByLabel('To', { exact: true }).first())
        await demo.type('alex@example.com')
        await demo.click(page.getByPlaceholder('Subject'))
        await demo.type('Q1 storefront roadmap')
        await demo.click(page.getByLabel('Message body'))
        await demo.type('Drafting the top three checkout priorities for January.')
        await demo.pause(700)
        await demo.click(page.getByRole('button', { name: 'Save draft' }))
        await demo.pause(1500)

        // Beat 2: switch to the Drafts tab and reopen the saved draft.
        const draftsTab = page
          .getByRole('button', { name: 'Drafts', exact: true })
          .or(page.getByRole('tab', { name: 'Drafts', exact: true }))
        await demo.click(draftsTab.first())
        await page.getByText('Q1 storefront roadmap').first().waitFor({ timeout: 10_000 })
        await demo.pause(1500)
        await demo.click(page.getByText('Q1 storefront roadmap').first())
        await page.getByPlaceholder('Subject').waitFor({ timeout: 10_000 })
        await demo.pause(2000)
      },
    })
  } finally {
    await launched.close()
  }
})
