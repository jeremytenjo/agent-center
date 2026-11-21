import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('agentCenterDesktop', {
  loadLayout: (scope?: unknown) => ipcRenderer.invoke('layout:load', scope),
  saveLayout: (layout: unknown, scope?: unknown) =>
    ipcRenderer.invoke('layout:save', layout, scope),
  listProjects: () => ipcRenderer.invoke('project:list'),
  openProject: (directory: string) => ipcRenderer.invoke('project:open', directory),
  createProject: () => ipcRenderer.invoke('project:create'),
  showProjects: () => ipcRenderer.invoke('project:home'),
  chooseProject: () => ipcRenderer.invoke('project:choose'),
  createPreview: (props: unknown) => ipcRenderer.invoke('preview:create', props),
  onPreviewMetadata: (callback: (metadata: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, metadata: unknown) =>
      callback(metadata)
    ipcRenderer.on('preview:metadata', listener)
    return () => ipcRenderer.removeListener('preview:metadata', listener)
  },
  setPreviewBounds: (props: unknown) => ipcRenderer.send('preview:bounds', props),
  removePreview: (id: string) => ipcRenderer.send('preview:remove', id),
  reloadPreview: (id: string) => ipcRenderer.send('preview:reload', id),
})
