import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('agentCenterDesktop', {
  loadLayout: () => ipcRenderer.invoke('layout:load'),
  saveLayout: (layout: unknown) => ipcRenderer.invoke('layout:save', layout),
  listProjects: () => ipcRenderer.invoke('project:list'),
  openProject: (directory: string) => ipcRenderer.invoke('project:open', directory),
  createProject: () => ipcRenderer.invoke('project:create'),
  showProjects: () => ipcRenderer.invoke('project:home'),
  chooseProject: () => ipcRenderer.invoke('project:choose'),
  createPreview: (props: unknown) => ipcRenderer.invoke('preview:create', props),
  setPreviewBounds: (props: unknown) => ipcRenderer.send('preview:bounds', props),
  removePreview: (id: string) => ipcRenderer.send('preview:remove', id),
})
