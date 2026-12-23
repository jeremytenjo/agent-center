import { randomBytes } from 'node:crypto'
import { BrowserWindow, dialog, shell } from 'electron'
import { z } from 'zod'
import { defaultPublishingRegistry } from '../../src/modules/content/core/publishing/defaultPublishingRegistry/defaultPublishingRegistry'
import { publishingOAuth } from '../../src/modules/content/core/publishing/publishingOAuth/publishingOAuth'
import { writePublishingCredential } from '../../src/modules/content/core/publishing/publishingCredentials/publishingCredentials'
import { ipcRouteFor } from '../ipcRoutes/ipcRoute'
import { publishingConfirmRoute } from './publishingConfirm'

/** The parts of a project window the publishing handlers check. */
type PublishingFrame = {
  window: BrowserWindow
  serverUrl?: string
  publishingHostToken?: string
  closing: boolean
}

const route = ipcRouteFor<PublishingFrame>()
const NOT_FOCUSED =
  'Open and focus Agent Center on macOS to connect a publishing account.'

/**
 * Publishing actions that need the desktop host: confirming an action, browser
 * OAuth for an account, and picking the portfolio website folder. Picking only
 * returns the path; linking it still goes through `publishing:confirm`.
 */
export const publishingRoutes = [
  publishingConfirmRoute,
  route({
    channel: 'publishing:choose-folder',
    mode: 'invoke',
    sender: 'appFrame',
    denied: 'Open Agent Center to choose a folder.',
    handle: async ({ target, event }) => {
      if (event.senderFrame !== event.sender.mainFrame)
        throw new Error('Open Agent Center to choose a folder.')
      const picked = await dialog.showOpenDialog(target.window, {
        title: 'Choose portfolio website folder',
        buttonLabel: 'Choose folder',
        properties: ['openDirectory'],
      })
      return picked.canceled ? null : (picked.filePaths[0] ?? null)
    },
  }),
  route({
    channel: 'publishing:oauth',
    mode: 'invoke',
    sender: 'appFrame',
    denied: NOT_FOCUSED,
    args: [z.unknown()],
    handle: async ({ target, event, args: [input] }) => {
      if (
        process.platform !== 'darwin' ||
        !target.publishingHostToken ||
        !target.serverUrl ||
        event.senderFrame !== event.sender.mainFrame ||
        !target.window.isFocused()
      )
        throw new Error(NOT_FOCUSED)
      const parsed = z
        .strictObject({
          destination: z.string().max(80),
          projectId: z.string().min(1).max(256).optional(),
          clientId: z.string().regex(/^[a-zA-Z0-9._-]{6,180}$/),
          media: z.boolean(),
          ownership: z.enum(['personal', 'project']),
        })
        .parse(input)
      const adapter = defaultPublishingRegistry.get(parsed.destination)
      if (!adapter?.oauth)
        throw new Error('Browser authorization is unavailable for this destination.')
      const key = target.publishingHostToken
      const serverUrl = target.serverUrl
      const answer = await dialog.showMessageBox(target.window, {
        type: 'question',
        message: 'Connect to ' + adapter.label + '?',
        detail: [
          'Continue in your browser with the account you want to connect.',
          parsed.ownership === 'personal'
            ? 'This account is available across projects.'
            : 'This account is limited to the selected project.',
          parsed.media
            ? 'Request publishing and media upload permissions.'
            : 'Request publishing permissions.',
        ].join('\n'),
        buttons: ['Cancel', 'Open browser'],
        defaultId: 0,
        cancelId: 0,
      })
      if (answer.response !== 1) return { cancelled: true }
      if (
        target.serverUrl !== serverUrl ||
        target.publishingHostToken !== key ||
        target.closing
      )
        throw new Error('The project changed before account authorization.')
      const { credential } = await publishingOAuth({
        config: adapter.oauth,
        clientId: parsed.clientId,
        media: parsed.media,
        openBrowser: (url) => shell.openExternal(url),
      })
      if (
        target.serverUrl !== serverUrl ||
        target.publishingHostToken !== key ||
        target.closing
      )
        throw new Error('The project changed during account authorization.')
      const reference = 'oauth-' + randomBytes(16).toString('hex')
      await writePublishingCredential({ destination: adapter.id, reference, credential })
      const response = await fetch(serverUrl + '/api/content/publishing', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-agent-center-publishing': key },
        body: JSON.stringify({
          operation: 'connect',
          destination: adapter.id,
          projectId: parsed.projectId,
          credential: reference,
          ownership: parsed.ownership,
        }),
        signal: AbortSignal.timeout(35_000),
      })
      const result = await response.json()
      if (!response.ok)
        throw new Error(
          result.error?.message ?? 'Could not connect the publishing account.',
        )
      return result
    },
  }),
]
