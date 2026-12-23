import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

import type {
  ProjectWheelOpening,
  ProjectWheelSnapshot,
} from '../../src/modules/projectWheel/core/projectWheelTypes'

/**
 * The overlay page's whole bridge: it hears when the wheel opens, changes or
 * closes, and can only ask the host to activate a wheel item or dismiss it.
 */
function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

contextBridge.exposeInMainWorld('projectWheel', {
  onOpen: (listener: (opening: ProjectWheelOpening) => void) =>
    subscribe('projectWheel:open', listener),
  onState: (listener: (snapshot: ProjectWheelSnapshot) => void) =>
    subscribe('projectWheel:state', listener),
  onCycle: (listener: (step: 1 | -1) => void) =>
    subscribe('projectWheel:cycle', listener),
  onClose: (listener: () => void) => subscribe('projectWheel:close', listener),
  activate: (itemId: string): Promise<void> =>
    ipcRenderer.invoke('projectWheel:activate', itemId),
  dismiss: (): void => ipcRenderer.send('projectWheel:dismiss'),
})
