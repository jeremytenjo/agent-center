import type { ElectronApplication } from '@playwright/test'

/**
 * Answers desktop IPC channels with fixed, fictional responses, so a post video
 * shows staged lists (projects, notifications) through the real UI. Only the
 * named channels change, and only in the app the recording launched.
 */
export async function stageIpcResponses(props: {
  app: ElectronApplication
  responses: Record<string, unknown>
}): Promise<void> {
  await props.app.evaluate(({ ipcMain }, responses) => {
    Object.entries(responses).forEach(([channel, response]) => {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, () => response)
    })
  }, props.responses)
}
