import { dialog } from 'electron'
import { z } from 'zod'
import { appRoute } from '../appWindows/appWindow'
import { publishingNeedsConfirmation } from '../../src/modules/content/core/publishing/publishingConfirmation/publishingConfirmation'

const NOT_FOCUSED = 'Open and focus Agent Center to confirm publication.'
const PROJECT_CHANGED = 'The project changed before publication could be confirmed.'

/**
 * Publishing asks the project server what an action will do, shows that in a
 * native dialog, and runs it only after the person confirms. Account setup
 * actions (`publishingNeedsConfirmation`) run without the dialog. The host
 * token never reaches the page.
 */
export const publishingConfirmRoute = appRoute({
  channel: 'publishing:confirm',
  mode: 'invoke',
  sender: 'appFrame',
  denied: NOT_FOCUSED,
  args: [z.unknown()],
  handle: async ({ target, event, args: [input] }) => {
    if (
      !target.publishingHostToken ||
      !target.serverUrl ||
      event.senderFrame !== event.sender.mainFrame ||
      !target.window.isFocused()
    )
      throw new Error(NOT_FOCUSED)
    const url = target.serverUrl
    const key = target.publishingHostToken
    const projectChanged = () =>
      target.serverUrl !== url || target.publishingHostToken !== key || target.closing
    const body = JSON.stringify(input)
    if (!body || body.length > 512 * 1024) throw new Error('Invalid publishing request.')
    const request = async (stage: 'describe' | 'execute') => {
      const response = await fetch(url + '/api/content/publishing', {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/json',
          'x-agent-center-publishing': key,
          'x-agent-center-publishing-stage': stage,
        },
        signal: AbortSignal.timeout(35_000),
      })
      const result = await response.json()
      if (!response.ok)
        throw new Error(result.error?.message ?? 'Publishing action failed.')
      return result
    }
    if (!publishingNeedsConfirmation(input)) return request('execute')
    const { confirmation } = await request('describe')
    if (!confirmation?.title || typeof confirmation.detail !== 'string')
      throw new Error('Invalid publishing confirmation.')
    if (projectChanged()) throw new Error(PROJECT_CHANGED)
    const answer = await dialog.showMessageBox(target.window, {
      type: 'question',
      message: confirmation.title,
      detail: confirmation.detail,
      buttons: ['Cancel', 'Confirm'],
      defaultId: 0,
      cancelId: 0,
    })
    if (answer.response !== 1) return { cancelled: true }
    if (projectChanged()) throw new Error(PROJECT_CHANGED)
    return request('execute')
  },
})
