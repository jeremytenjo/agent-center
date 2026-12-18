import type { BrowserWindow, IpcMain, WebContents } from 'electron'

import { createPersonalAssistantAsk } from './personalAssistantAsk'

type AppWindowLike = {
  window: BrowserWindow
  project: string
  projectsScreen: boolean
  serverUrl?: string
}

/**
 * Conversations the host starts for a window to open: the database banner's
 * Database Update Agent conversation for its project window, and HQ's Ask buttons for the Projects
 * window's Personal Assistant. An HQ ask's project is the asking window's,
 * never the request's.
 */
export function registerPendingConversations(props: {
  ipcMain: IpcMain
  windowFor: (sender: WebContents) => AppWindowLike | undefined
  openProjectsWindow: () => Promise<void>
  projectsWindow: () => AppWindowLike | undefined
  databaseAgent: {
    start: () => Promise<{ conversationId: string }>
    takePending: (directory: string) => string | null
  }
}): void {
  const ask = createPersonalAssistantAsk({
    openProjects: async () => {
      await props.openProjectsWindow()
      return props.projectsWindow()?.serverUrl
    },
    notify: () =>
      props.projectsWindow()?.window.webContents.send('personal-assistant:pending'),
  })
  props.ipcMain.handle('host:database-agent', (event) => {
    if (!props.windowFor(event.sender)) throw new Error('Invalid sender')
    return props.databaseAgent.start()
  })
  props.ipcMain.handle('conversations:take-pending', (event) => {
    const target = props.windowFor(event.sender)
    return target && !target.projectsScreen
      ? props.databaseAgent.takePending(target.project)
      : null
  })
  props.ipcMain.handle('personal-assistant:ask', (event, input: unknown) => {
    const target = props.windowFor(event.sender)
    if (!target || target.projectsScreen) throw new Error('Invalid sender')
    return ask.start({ projectPath: target.project, ask: input })
  })
  props.ipcMain.handle('personal-assistant:take-pending', (event) =>
    props.windowFor(event.sender)?.projectsScreen ? ask.takePending() : null,
  )
}
