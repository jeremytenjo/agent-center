const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('agentCenterDesktop', {
  loadLayout: () => ipcRenderer.invoke('layout:load'),
  saveLayout: (layout) => ipcRenderer.invoke('layout:save', layout),
  listProjects: () => ipcRenderer.invoke('project:list'),
  openProject: (directory) => ipcRenderer.invoke('project:open', directory),
  createProject: () => ipcRenderer.invoke('project:create'),
  showProjects: () => ipcRenderer.invoke('project:home'),
  chooseProject: () => ipcRenderer.invoke('project:choose'),
  createPreview: (props) => ipcRenderer.invoke('preview:create', props),
  setPreviewBounds: (props) => ipcRenderer.send('preview:bounds', props),
  removePreview: (id) => ipcRenderer.send('preview:remove', id),
})
