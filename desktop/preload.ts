import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('agentCenterDesktop', {
  isMac: process.platform === 'darwin',
  isAlwaysOnTop: () => ipcRenderer.invoke('window:is-always-on-top'),
  toggleAlwaysOnTop: () => ipcRenderer.invoke('window:toggle-always-on-top'),
  setChatView: (request: unknown) => ipcRenderer.invoke('window:chat-view', request),
  savedChatView: (): boolean => ipcRenderer.sendSync('window:read-chat-view'),
  saveChatView: (enabled: boolean) =>
    ipcRenderer.invoke('window:save-chat-view', enabled),
  savedHiddenPanels: (): string[] => ipcRenderer.sendSync('window:read-hidden-panels'),
  saveHiddenPanels: (hiddenPanels: string[]) =>
    ipcRenderer.invoke('window:save-hidden-panels', hiddenPanels),
  systemPermissions: () => ipcRenderer.invoke('permissions:status'),
  requestSystemPermission: (permission: string) =>
    ipcRenderer.invoke('permissions:request', permission),
  focusWindow: () => ipcRenderer.send('window:focus'),
  shareFile: (file: { filename: string; bytes: ArrayBuffer }) =>
    ipcRenderer.invoke('window:share-file', file),
  showTitleBarMenu: (props: unknown) => ipcRenderer.send('window:title-menu', props),
  reloadHost: () => ipcRenderer.send('window:reload-host'),
  onTitleBarMenuAction: (callback: (action: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: string) =>
      callback(action)
    ipcRenderer.on('window:title-menu-action', listener)
    return () => ipcRenderer.removeListener('window:title-menu-action', listener)
  },
  connectPublishingOAuth: (input: unknown) =>
    ipcRenderer.invoke('publishing:oauth', input),
  confirmPublishing: (input: unknown) => ipcRenderer.invoke('publishing:confirm', input),
  choosePublishingFolder: () => ipcRenderer.invoke('publishing:choose-folder'),
  gmailStatus: () => ipcRenderer.invoke('personalConnections:gmail-status'),
  connectGmailCli: (input: unknown) =>
    ipcRenderer.invoke('personalConnections:gmail-connect-cli', input),
  connectGmail: (input: unknown) =>
    ipcRenderer.invoke('personalConnections:gmail-connect', input),
  cancelGmailConnect: () => ipcRenderer.invoke('personalConnections:gmail-cancel'),
  testGmail: () => ipcRenderer.invoke('personalConnections:gmail-test'),
  disconnectGmail: () => ipcRenderer.invoke('personalConnections:gmail-disconnect'),
  controlInitiative: (input: unknown) => ipcRenderer.invoke('handoffs:control', input),
  projectBootstrap: () => ipcRenderer.invoke('project:bootstrap'),
  saveProjectStartup: (snapshot: unknown) =>
    ipcRenderer.invoke('project:startup-save', snapshot),
  loadLayout: (scope?: unknown) => ipcRenderer.invoke('layout:load', scope),
  saveLayout: (layout: unknown, scope?: unknown) =>
    ipcRenderer.invoke('layout:save', layout, scope),
  onLayoutChanged: (
    callback: (event: { scope: string; workspaceId?: string; layout: unknown }) => void,
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { scope: string; workspaceId?: string; layout: unknown },
    ) => callback(payload)
    ipcRenderer.on('layout:changed', listener)
    return () => ipcRenderer.removeListener('layout:changed', listener)
  },
  listProjects: (options?: unknown) => ipcRenderer.invoke('project:list', options),
  projectLogo: () => ipcRenderer.invoke('project:logo'),
  listNotifications: (props: unknown) => ipcRenderer.invoke('notifications:list', props),
  archiveNotifications: (props: unknown) =>
    ipcRenderer.invoke('notifications:archive', props),
  markNotificationsRead: (props: unknown) =>
    ipcRenderer.invoke('notifications:read', props),
  openNotification: (notification: unknown) =>
    ipcRenderer.invoke('notifications:open', notification),
  takePendingNotification: () => ipcRenderer.invoke('notifications:take-pending'),
  onNotificationsChanged: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('notifications:changed', listener)
    return () => ipcRenderer.removeListener('notifications:changed', listener)
  },
  onNotificationOpen: (callback: (notification: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, notification: unknown) =>
      callback(notification)
    ipcRenderer.on('notifications:open', listener)
    return () => ipcRenderer.removeListener('notifications:open', listener)
  },
  projectHomeReady: () => ipcRenderer.send('project:home-ready'),
  setProjectPinned: (path: string, pinned: boolean) =>
    ipcRenderer.invoke('project:set-pinned', path, pinned),
  setProjectLogoPath: (path: string) => ipcRenderer.invoke('project:set-logo-path', path),
  openProject: (directory: string, options?: { keepCaller?: boolean }) =>
    ipcRenderer.invoke('project:open', directory, options),
  projectCreationLocation: () => ipcRenderer.invoke('project:create-location'),
  browseProjectCreationLocation: () => ipcRenderer.invoke('project:create-browse'),
  checkProjectDestination: (name: string) =>
    ipcRenderer.invoke('project:create-check', name),
  createProject: (name: string, retry: boolean) =>
    ipcRenderer.invoke('project:create', name, retry),
  revealProjectCreationFolder: (name: string) =>
    ipcRenderer.invoke('project:create-reveal', name),
  showProjects: () => ipcRenderer.invoke('project:home'),
  removeProject: () => ipcRenderer.invoke('project:remove'),
  revealProject: (relativePath?: string) =>
    ipcRenderer.invoke('project:reveal', relativePath),
  hostStatus: () => ipcRenderer.invoke('host:status'),
  updateHost: (selection?: unknown) => ipcRenderer.invoke('host:update', selection),
  onOpenPromotion: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('host:open-promotion', listener)
    return () => ipcRenderer.removeListener('host:open-promotion', listener)
  },
  rollbackHost: () => ipcRenderer.invoke('host:rollback'),
  startDatabaseAgent: () => ipcRenderer.invoke('host:database-agent'),
  takePendingConversation: () => ipcRenderer.invoke('conversations:take-pending'),
  askPersonalAssistant: (ask: unknown) =>
    ipcRenderer.invoke('personal-assistant:ask', ask),
  takePendingPersonalAssistant: () =>
    ipcRenderer.invoke('personal-assistant:take-pending'),
  onPersonalAssistantPending: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('personal-assistant:pending', listener)
    return () => ipcRenderer.removeListener('personal-assistant:pending', listener)
  },
  onBrowserAgentAction: (callback: (action: { tabId: string }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: { tabId: string }) =>
      callback(action)
    ipcRenderer.on('browser:agent-action', listener)
    return () => ipcRenderer.removeListener('browser:agent-action', listener)
  },
  onConversationPending: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('conversations:pending', listener)
    return () => ipcRenderer.removeListener('conversations:pending', listener)
  },
  projectWheelSettings: () => ipcRenderer.invoke('projectWheel:settings'),
  saveProjectWheelSettings: (settings: unknown) =>
    ipcRenderer.invoke('projectWheel:save-settings', settings),
  keepAwakeStatus: () => ipcRenderer.invoke('keepAwake:status'),
  saveKeepAwakeSettings: (settings: unknown) =>
    ipcRenderer.invoke('keepAwake:save-settings', settings),
  validateKeepAwake: () => ipcRenderer.invoke('keepAwake:validate'),
  phoneAccessStatus: () => ipcRenderer.invoke('phoneAccess:status'),
  savePhoneAccessSettings: (settings: unknown) =>
    ipcRenderer.invoke('phoneAccess:save-settings', settings),
  pairPhone: () => ipcRenderer.invoke('phoneAccess:pair'),
  openPhoneUrl: (url: string) => ipcRenderer.invoke('phoneAccess:open-url', url),
  revokePhone: (id: string) => ipcRenderer.invoke('phoneAccess:revoke', id),
  takeNewProjectRequest: () => ipcRenderer.invoke('project:take-new-request'),
  onNewProjectRequest: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('project:new-request', listener)
    return () => ipcRenderer.removeListener('project:new-request', listener)
  },
  chooseProject: () => ipcRenderer.invoke('project:choose'),
  initGitAndOpenProject: () => ipcRenderer.invoke('project:init-git'),
  onProjectInitProgress: (callback: (progress: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: unknown) =>
      callback(progress)
    ipcRenderer.on('project:init-progress', listener)
    return () => ipcRenderer.removeListener('project:init-progress', listener)
  },
  createPreview: (props: unknown) => ipcRenderer.invoke('preview:create', props),
  loadBrowserHistory: () => ipcRenderer.invoke('browser-history:load'),
  loadBrowserFavorites: () => ipcRenderer.invoke('browser-favorites:load'),
  setBrowserFavorite: (entry: unknown, favorite: boolean) =>
    ipcRenderer.invoke('browser-favorites:set', { entry, favorite }),
  loadBrowserProfiles: () => ipcRenderer.invoke('browser-profiles:load'),
  selectBrowserProfile: (profileId: string) =>
    ipcRenderer.invoke('browser-profiles:select', { profileId }),
  createBrowserProfile: (name: string, select = true) =>
    ipcRenderer.invoke('browser-profiles:create', { name, select }),
  deleteBrowserProfile: (profileId: string) =>
    ipcRenderer.invoke('browser-profiles:delete', { profileId }),
  onBrowserProfilesChanged: (callback: (snapshot: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: unknown) =>
      callback(snapshot)
    ipcRenderer.on('browser-profiles:changed', listener)
    return () => ipcRenderer.removeListener('browser-profiles:changed', listener)
  },
  capturePreview: (id: string) => ipcRenderer.invoke('preview:capture', id),
  showPreviewPageMenu: (id: string) => ipcRenderer.send('preview:page-menu', { id }),
  onPreviewMenuAction: (callback: (action: { id: string; action: string }) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      action: { id: string; action: string },
    ) => callback(action)
    ipcRenderer.on('preview:menu-action', listener)
    return () => ipcRenderer.removeListener('preview:menu-action', listener)
  },
  recordBrowserHistory: (entry: unknown) =>
    ipcRenderer.invoke('browser-history:record', { entry }),
  onPreviewMetadata: (callback: (metadata: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, metadata: unknown) =>
      callback(metadata)
    ipcRenderer.on('preview:metadata', listener)
    return () => ipcRenderer.removeListener('preview:metadata', listener)
  },
  onPreviewState: (callback: (state: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) =>
      callback(state)
    ipcRenderer.on('preview:state', listener)
    return () => ipcRenderer.removeListener('preview:state', listener)
  },
  onPreviewFindRequest: (callback: (request: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: unknown) =>
      callback(request)
    ipcRenderer.on('preview:find-request', listener)
    return () => ipcRenderer.removeListener('preview:find-request', listener)
  },
  onPreviewFocusAddress: (callback: (request: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: unknown) =>
      callback(request)
    ipcRenderer.on('preview:focus-address', listener)
    return () => ipcRenderer.removeListener('preview:focus-address', listener)
  },
  onPreviewPopupTab: (callback: (request: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: unknown) =>
      callback(request)
    ipcRenderer.on('preview:popup-tab', listener)
    return () => ipcRenderer.removeListener('preview:popup-tab', listener)
  },
  onPreviewAgentTab: (callback: (request: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: unknown) =>
      callback(request)
    ipcRenderer.on('preview:agent-tab', listener)
    return () => ipcRenderer.removeListener('preview:agent-tab', listener)
  },
  onPreviewFocusTab: (callback: (request: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: unknown) =>
      callback(request)
    ipcRenderer.on('preview:focus-tab', listener)
    return () => ipcRenderer.removeListener('preview:focus-tab', listener)
  },
  onPreviewClosed: (callback: (request: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: unknown) =>
      callback(request)
    ipcRenderer.on('preview:closed', listener)
    return () => ipcRenderer.removeListener('preview:closed', listener)
  },
  onPreviewNewTabRequest: (callback: (request: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: unknown) =>
      callback(request)
    ipcRenderer.on('preview:new-tab-request', listener)
    return () => ipcRenderer.removeListener('preview:new-tab-request', listener)
  },
  onPreviewCloseTabRequest: (callback: (request: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: unknown) =>
      callback(request)
    ipcRenderer.on('preview:close-tab-request', listener)
    return () => ipcRenderer.removeListener('preview:close-tab-request', listener)
  },
  onPreviewReopenTab: (callback: (request?: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request?: unknown) =>
      callback(request)
    ipcRenderer.on('preview:reopen-closed-tab', listener)
    return () => ipcRenderer.removeListener('preview:reopen-closed-tab', listener)
  },
  onPreviewCycleSectionTab: (
    callback: (direction: 'next' | 'previous', request?: { id?: string }) => void,
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      props?: { direction?: unknown; id?: unknown },
    ) =>
      callback(
        props?.direction === 'previous' ? 'previous' : 'next',
        typeof props?.id === 'string' ? { id: props.id } : undefined,
      )
    ipcRenderer.on('preview:cycle-section-tab', listener)
    return () => ipcRenderer.removeListener('preview:cycle-section-tab', listener)
  },
  onCloseActiveTab: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('app:close-active-tab', listener)
    return () => ipcRenderer.removeListener('app:close-active-tab', listener)
  },
  onOpenNpmScriptsRequest: (callback: (request: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: unknown) =>
      callback(request)
    ipcRenderer.on('preview:open-npm-scripts-request', listener)
    return () => ipcRenderer.removeListener('preview:open-npm-scripts-request', listener)
  },
  onOpenFileSearchRequest: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('preview:open-file-search-request', listener)
    return () => ipcRenderer.removeListener('preview:open-file-search-request', listener)
  },
  navigatePreview: (id: string, url: string) =>
    ipcRenderer.invoke('preview:navigate', { id, url }),
  backPreview: (id: string) => ipcRenderer.send('preview:back', { id }),
  forwardPreview: (id: string) => ipcRenderer.send('preview:forward', { id }),
  togglePreviewDevTools: (id: string) =>
    ipcRenderer.send('preview:toggle-devtools', { id }),
  zoomPreview: (id: string, action: 'in' | 'out' | 'reset') =>
    ipcRenderer.send('preview:zoom', { id, action }),
  findPreview: (id: string, text: string, forward: boolean, findNext: boolean) =>
    ipcRenderer.send('preview:find', { id, text, forward, findNext }),
  stopFindPreview: (id: string) => ipcRenderer.send('preview:stop-find', { id }),
  emulatePreview: (id: string, width: number, height: number) =>
    ipcRenderer.send('preview:emulate', { id, width, height, enabled: true }),
  disablePreviewEmulation: (id: string) =>
    ipcRenderer.send('preview:emulate', { id, enabled: false }),
  openPreviewExternal: (id: string) => ipcRenderer.send('preview:open-external', { id }),
  clearPreviewStorage: (id: string) =>
    ipcRenderer.invoke('preview:clear-storage', { id }),
  setPreviewBounds: (props: unknown) => ipcRenderer.send('preview:bounds', props),
  removePreview: (id: string) => ipcRenderer.send('preview:remove', id),
  reloadPreview: (id: string) => ipcRenderer.send('preview:reload', id),
})

const reportEditableFocus = (): void => {
  const active = document.activeElement
  const editable =
    active instanceof HTMLElement &&
    (active.matches('input, textarea, select') || active.isContentEditable)
  ipcRenderer.send('app:editable-focus', editable)
}
document.addEventListener('focusin', reportEditableFocus, true)
document.addEventListener('focusout', () => setTimeout(reportEditableFocus, 0), true)
