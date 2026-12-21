import { test } from '@playwright/test'
import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('attachments in compose and replies', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-20-attachments-in-email-compose-and-replies',
      fileName: 'email-attachments.mp4',
      prepare: async ({ page }) => fakeMailbox({ page, ...demoMailbox() }),
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/email/work'
        })
        await page.getByText(demoThreadSubject).first().waitFor()
        await page.getByLabel('Compose email').click()
        await page.getByPlaceholder('Subject').fill('Friday launch')
        await page
          .getByLabel('Message body')
          .fill('Here’s the final checklist for Friday.')
      },
      scenario: async ({ page, demo }) => {
        const attach = async (name: string, names: string[]) => {
          await demo.moveTo(page.getByRole('button', { name, exact: true }))
          await demo.pause(500)
          await page
            .locator('input[type=file][multiple]')
            .last()
            .setInputFiles(
              names.map((name) => ({
                name,
                mimeType: 'text/plain',
                buffer: Buffer.from('Check links and publish at noon.'),
              })),
            )
          await demo.pause(1800)
        }
        await demo.pause(1200)
        await attach('Attach', ['Checklist.txt', 'Notes.txt'])
        await demo.click(page.getByLabel('Remove Notes.txt'))
        await demo.pause(1100)
        await demo.press('Escape')
        await demo.click(page.getByText(demoThreadSubject).first())
        await demo.pause(1300)
        await demo.press('r')
        await demo.type('Ready for noon. Checklist attached!')
        await attach('Attach files', ['Checklist.txt'])
        await page.getByLabel('Remove Checklist.txt').waitFor()
        await demo.pause(900)
      },
    })
  } finally {
    await launched.close()
  }
})
