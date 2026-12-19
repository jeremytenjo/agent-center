import type { BrowserWindow } from 'electron'
import { z } from 'zod'

import { ipcRouteFor } from '../ipcRoutes/ipcRoute'
import { createPersonalAssistantAsk } from './personalAssistantAsk'

type AppWindowLike = {
  window: BrowserWindow
  project: string
  projectsScreen: boolean
  serverUrl?: string
}

const route = ipcRouteFor<AppWindowLike>()

/**
 * Conversations the host starts for a window to open: the database banner's
 * Database Update Agent conversation for its project window, and HQ's Ask buttons for the Projects
 * window's Personal Assistant. An HQ ask's project is the asking window's,
 * never the request's.
 */
export function pendingConversationRoutes(props: {
  openProjectsWindow: () => Promise<void>
  projectsWindow: () => AppWindowLike | undefined
  databaseAgent: {
    start: () => Promise<{ conversationId: string }>
    takePending: (directory: string) => string | null
  }
}) {
  const ask = createPersonalAssistantAsk({
    openProjects: async () => {
      await props.openProjectsWindow()
      return props.projectsWindow()?.serverUrl
    },
    notify: () =>
      props.projectsWindow()?.window.webContents.send('personal-assistant:pending'),
  })
  return [
    route({
      channel: 'host:database-agent',
      mode: 'invoke',
      sender: 'window',
      handle: () => props.databaseAgent.start(),
    }),
    route({
      channel: 'conversations:take-pending',
      mode: 'invoke',
      sender: 'window',
      refused: { value: null },
      handle: ({ target }) =>
        target.projectsScreen ? null : props.databaseAgent.takePending(target.project),
    }),
    route({
      channel: 'personal-assistant:ask',
      mode: 'invoke',
      sender: 'window',
      args: [z.unknown()],
      handle: ({ target, args: [input] }) => {
        if (target.projectsScreen) throw new Error('Invalid sender')
        return ask.start({ projectPath: target.project, ask: input })
      },
    }),
    route({
      channel: 'personal-assistant:take-pending',
      mode: 'invoke',
      sender: 'projectsScreen',
      refused: { value: null },
      handle: () => ask.takePending(),
    }),
  ]
}
