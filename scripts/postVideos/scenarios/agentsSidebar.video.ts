import { test } from '@playwright/test'

import { demoMailbox } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'
import { demoProjects } from '../utils/stageProjectList/demoProjects'
import { stageProjectList } from '../utils/stageProjectList/stageProjectList'

test('one Agents sidebar across Agent Center', async () => {
  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'release notes',
        title: 'Draft Friday release notes',
        reply:
          "Here's a first pass for Friday's release notes:\n\n- **Email threads** now read like a conversation, with quoted history collapsed.\n- **Shared browser profiles** keep you signed in across projects.\n- **Phone access** gets swipe to settle and quieter notifications.\n\nWant me to tighten the wording or add the bug fixes?",
      },
    ],
  })
  try {
    await fakeMailbox({ page: launched.window, ...demoMailbox() })
    await stageProjectList({ app: launched.app, projects: demoProjects })
    await recordPostVideo({
      launched,
      post: '2026-12-19-one-agents-sidebar-across-agent-center',
      fileName: 'one-agents-sidebar.mp4',
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/personal-assistant'
        })
        await page.getByRole('button', { name: 'New Agent' }).first().click()
        await page.waitForTimeout(1500)
        await page.keyboard.type(
          'Draft the release notes for Friday from this week of work',
        )
        await page.keyboard.press('Enter')
        await page
          .getByText('Want me to tighten the wording')
          .waitFor({ timeout: 60_000 })
        await page.waitForTimeout(1500)
      },
      scenario: async ({ page, demo }) => {
        const tab = (name: string) => page.getByRole('tab', { name, exact: true })
        await demo.pause(1500)
        await demo.click(tab('Projects').first())
        await demo.pause(1800)
        await demo.click(tab('Email').first())
        await demo.pause(1800)
        await demo.click(tab('Settings').first())
        await demo.pause(1800)
        await demo.press('Meta+b')
        await demo.pause(1600)
        await demo.click(page.getByRole('button', { name: 'Show the agent sidebar' }))
        await demo.pause(1200)
        await demo.click(tab('Personal Assistant').first())
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
  }
})
