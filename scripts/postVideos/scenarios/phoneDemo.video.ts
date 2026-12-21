import { test } from '@playwright/test'

import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('Agent Center on my phone', async () => {
  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'What does Morgan need',
        reply:
          "Morgan fixed both staging links and is asking whether noon still works. Want me to draft a reply saying you're good to ship?",
      },
    ],
  })
  try {
    // Two assistant conversations to swipe through on the Assistant tab.
    await Promise.all(
      ['Plan the Friday launch', 'Summarize this week in storefront'].map((title) =>
        launched.api({
          path: '/api/agent-conversations?scope=global',
          body: { typeId: 'personal-assistant', title },
        }),
      ),
    )
    await recordPostVideo({
      launched,
      phone: true,
      post: '2026-12-19-taking-agent-center-with-me-on-my-phone',
      fileName: 'agent-center-phone-demo.mp4',
      prepare: async ({ page }) => fakeMailbox({ page, ...demoMailbox() }),
      setup: async ({ page }) => {
        await page.getByRole('button', { name: 'New Agent' }).first().waitFor()
      },
      scenario: async ({ page, demo }) => {
        const tab = (name: string) =>
          page
            .getByRole('link', { name, exact: true })
            .or(page.getByRole('tab', { name, exact: true }))
            .first()
        await demo.pause(1500)
        await demo.click(tab('HQ'))
        await demo.pause(1600)
        await demo.click(tab('Chat'))
        await demo.pause(1000)
        await demo.click(tab('Email'))
        await page.getByText(demoThreadSubject).waitFor()
        await demo.pause(900)
        await demo.click(page.getByText(demoThreadSubject))
        await page
          .getByText('Fixed both links. Are we good to ship at noon?')
          .last()
          .waitFor()
        await demo.pause(1800)
        await demo.click(
          page.getByRole('button', { name: 'Open agent conversation for this email' }),
        )
        await demo.pause(1200)
        await demo.click(page.getByRole('textbox').last())
        await demo.type('What does Morgan need from me?')
        await demo.press('Enter')
        await page.getByText('Want me to draft a reply').waitFor({ timeout: 30_000 })
        await demo.pause(2500)
        // Back returns to the email the conversation came from.
        await demo.click(page.getByRole('button', { name: 'Back to agents' }))
        await page
          .getByText('Fixed both links. Are we good to ship at noon?')
          .last()
          .waitFor()
        await demo.pause(1200)
        await demo.click(page.getByRole('button', { name: 'Back to inbox' }))
        await page.getByText('Sketches for review').waitFor()
        await demo.pause(700)
        await demo.click(tab('Assistant'))
        await page.getByText('Plan the Friday launch').waitFor()
        await demo.pause(1200)
        await demo.swipe(page.getByText('Plan the Friday launch'), -260)
        await page.getByRole('button', { name: 'Undo' }).waitFor()
        await demo.pause(1600)
        await demo.click(page.getByRole('button', { name: 'Undo' }))
        await page.getByText('Plan the Friday launch').waitFor()
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
  }
})
