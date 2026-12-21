import { readFileSync } from 'node:fs'
import { test } from '@playwright/test'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'
test('follow a desktop IPC route', async () => {
  // Real excerpts of the desktop source. They are fragments, so type checking is off for them.
  const excerpt = (file: string, start: string, count: number, before = 0) => {
    const lines = readFileSync('desktop/' + file, 'utf8').split('\n')
    const i = lines.findIndex((line) => line.includes(start))
    if (i < 0) throw Error(start)
    const block = lines.slice(i - before, i - before + count)
    const indent = Math.min(
      ...block
        .filter((line) => line.trim())
        .map((line) => line.length - line.trimStart().length),
    )
    return (
      [
        '// @ts-nocheck: excerpt from desktop/' + file,
        // The last line may close an item in a longer list; drop its comma.
        ...block.map((line, index) =>
          index === block.length - 1
            ? line.slice(indent).replace(/,$/, '')
            : line.slice(indent),
        ),
      ].join('\n') + '\n'
    )
  }
  const { launched } = await launchDemoApp({
    files: {
      'desktop/main.ts': excerpt('main.ts', 'registerIpcRoutes({', 41),
      'desktop/hostNotifications.ts': excerpt(
        'notifications/hostNotifications.ts',
        "channel: 'notifications:read'",
        9,
        1,
      ),
      'desktop/ipcRoute.ts': excerpt('ipcRoutes/ipcRoute.ts', '/** Checks one call', 19),
    },
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-19-splitting-electron-main-into-ipc-route-tables',
      fileName: 'ipc-route-tour.mp4',
      setup: async ({ page }) => {
        await page.getByRole('tab', { name: 'Files', exact: true }).click()
        await page.getByRole('button', { name: 'desktop', exact: true }).click()
        await page.getByRole('button', { name: 'main.ts', exact: true }).click()
        await page
          .locator('.cm-content')
          .getByText('registerIpcRoutes', { exact: false })
          .first()
          .waitFor()
      },
      scenario: async ({ page, demo }) => {
        const line = (text: string) =>
          page.locator('.cm-line').filter({ hasText: text }).first()
        // Opening a file switches to the editor, so go back to the Files tab first.
        const openFile = async (name: string) => {
          await demo.click(page.getByRole('tab', { name: 'Files', exact: true }))
          await demo.pause(500)
          const file = page.getByRole('button', { name, exact: true }).first()
          if (!(await file.isVisible()))
            await demo.click(page.getByRole('button', { name: 'desktop', exact: true }))
          await demo.click(file)
        }
        await demo.pause(1200)
        await demo.moveTo(line('notifications.routes'))
        await demo.pause(1800)
        await openFile('hostNotifications.ts')
        await demo.pause(1400)
        await demo.moveTo(line('args: [z.object'))
        await demo.pause(2100)
        await openFile('ipcRoute.ts')
        await demo.pause(1400)
        await demo.moveTo(line('props.senders'))
        await demo.pause(1300)
        await demo.moveTo(line('schema.safeParse'))
        await demo.pause(2300)
      },
    })
  } finally {
    await launched.close()
  }
})
