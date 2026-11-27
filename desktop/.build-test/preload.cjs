"use strict";

// desktop/preload.ts
var import_electron = require("electron");
import_electron.contextBridge.exposeInMainWorld("agentCenterDesktop", {
  isMac: process.platform === "darwin",
  isAlwaysOnTop: () => import_electron.ipcRenderer.invoke("window:is-always-on-top"),
  toggleAlwaysOnTop: () => import_electron.ipcRenderer.invoke("window:toggle-always-on-top"),
  focusWindow: () => import_electron.ipcRenderer.send("window:focus"),
  showTitleBarMenu: (props) => import_electron.ipcRenderer.send("window:title-menu", props),
  onTitleBarMenuAction: (callback) => {
    const listener = (_event, action) => callback(action);
    import_electron.ipcRenderer.on("window:title-menu-action", listener);
    return () => import_electron.ipcRenderer.removeListener("window:title-menu-action", listener);
  },
  loadLayout: (scope) => import_electron.ipcRenderer.invoke("layout:load", scope),
  saveLayout: (layout, scope) => import_electron.ipcRenderer.invoke("layout:save", layout, scope),
  listProjects: () => import_electron.ipcRenderer.invoke("project:list"),
  listNotifications: (props) => import_electron.ipcRenderer.invoke("notifications:list", props),
  archiveNotifications: (props) => import_electron.ipcRenderer.invoke("notifications:archive", props),
  openNotification: (notification) => import_electron.ipcRenderer.invoke("notifications:open", notification),
  takePendingNotification: () => import_electron.ipcRenderer.invoke("notifications:take-pending"),
  onNotificationsChanged: (callback) => {
    const listener = () => callback();
    import_electron.ipcRenderer.on("notifications:changed", listener);
    return () => import_electron.ipcRenderer.removeListener("notifications:changed", listener);
  },
  onNotificationOpen: (callback) => {
    const listener = (_event, notification) => callback(notification);
    import_electron.ipcRenderer.on("notifications:open", listener);
    return () => import_electron.ipcRenderer.removeListener("notifications:open", listener);
  },
  projectHomeReady: () => import_electron.ipcRenderer.send("project:home-ready"),
  setProjectPinned: (path, pinned) => import_electron.ipcRenderer.invoke("project:set-pinned", path, pinned),
  setProjectLogoPattern: (pattern) => import_electron.ipcRenderer.invoke("project:set-logo-pattern", pattern),
  setProjectLogoPath: (path) => import_electron.ipcRenderer.invoke("project:set-logo-path", path),
  openProject: (directory) => import_electron.ipcRenderer.invoke("project:open", directory),
  createProject: () => import_electron.ipcRenderer.invoke("project:create"),
  showProjects: () => import_electron.ipcRenderer.invoke("project:home"),
  removeProject: () => import_electron.ipcRenderer.invoke("project:remove"),
  revealProject: () => import_electron.ipcRenderer.invoke("project:reveal"),
  hostStatus: () => import_electron.ipcRenderer.invoke("host:status"),
  updateHost: () => import_electron.ipcRenderer.invoke("host:update"),
  rollbackHost: () => import_electron.ipcRenderer.invoke("host:rollback"),
  chooseProject: () => import_electron.ipcRenderer.invoke("project:choose"),
  onProjectInitProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    import_electron.ipcRenderer.on("project:init-progress", listener);
    return () => import_electron.ipcRenderer.removeListener("project:init-progress", listener);
  },
  createPreview: (props) => import_electron.ipcRenderer.invoke("preview:create", props),
  loadBrowserHistory: () => import_electron.ipcRenderer.invoke("browser-history:load"),
  loadBrowserFavorites: () => import_electron.ipcRenderer.invoke("browser-favorites:load"),
  setBrowserFavorite: (entry, favorite) => import_electron.ipcRenderer.invoke("browser-favorites:set", { entry, favorite }),
  capturePreview: (id) => import_electron.ipcRenderer.invoke("preview:capture", id),
  showPreviewPageMenu: (id) => import_electron.ipcRenderer.send("preview:page-menu", { id }),
  onPreviewMenuAction: (callback) => {
    const listener = (_event, action) => callback(action);
    import_electron.ipcRenderer.on("preview:menu-action", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:menu-action", listener);
  },
  recordBrowserHistory: (entry) => import_electron.ipcRenderer.invoke("browser-history:record", { entry }),
  onPreviewMetadata: (callback) => {
    const listener = (_event, metadata) => callback(metadata);
    import_electron.ipcRenderer.on("preview:metadata", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:metadata", listener);
  },
  onPreviewState: (callback) => {
    const listener = (_event, state) => callback(state);
    import_electron.ipcRenderer.on("preview:state", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:state", listener);
  },
  onPreviewFindRequest: (callback) => {
    const listener = (_event, request) => callback(request);
    import_electron.ipcRenderer.on("preview:find-request", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:find-request", listener);
  },
  onPreviewFocusAddress: (callback) => {
    const listener = (_event, request) => callback(request);
    import_electron.ipcRenderer.on("preview:focus-address", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:focus-address", listener);
  },
  onPreviewPopupTab: (callback) => {
    const listener = (_event, request) => callback(request);
    import_electron.ipcRenderer.on("preview:popup-tab", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:popup-tab", listener);
  },
  onPreviewClosed: (callback) => {
    const listener = (_event, request) => callback(request);
    import_electron.ipcRenderer.on("preview:closed", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:closed", listener);
  },
  onPreviewNewTabRequest: (callback) => {
    const listener = (_event, request) => callback(request);
    import_electron.ipcRenderer.on("preview:new-tab-request", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:new-tab-request", listener);
  },
  onPreviewCloseTabRequest: (callback) => {
    const listener = (_event, request) => callback(request);
    import_electron.ipcRenderer.on("preview:close-tab-request", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:close-tab-request", listener);
  },
  onPreviewReopenTab: (callback) => {
    const listener = () => callback();
    import_electron.ipcRenderer.on("preview:reopen-closed-tab", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:reopen-closed-tab", listener);
  },
  onPreviewCycleSectionTab: (callback) => {
    const listener = (_event, props) => callback(props?.direction === "previous" ? "previous" : "next");
    import_electron.ipcRenderer.on("preview:cycle-section-tab", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:cycle-section-tab", listener);
  },
  onCloseActiveTab: (callback) => {
    const listener = () => callback();
    import_electron.ipcRenderer.on("app:close-active-tab", listener);
    return () => import_electron.ipcRenderer.removeListener("app:close-active-tab", listener);
  },
  onOpenNpmScriptsRequest: (callback) => {
    const listener = (_event, request) => callback(request);
    import_electron.ipcRenderer.on("preview:open-npm-scripts-request", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:open-npm-scripts-request", listener);
  },
  onOpenFileSearchRequest: (callback) => {
    const listener = () => callback();
    import_electron.ipcRenderer.on("preview:open-file-search-request", listener);
    return () => import_electron.ipcRenderer.removeListener("preview:open-file-search-request", listener);
  },
  navigatePreview: (id, url) => import_electron.ipcRenderer.invoke("preview:navigate", { id, url }),
  backPreview: (id) => import_electron.ipcRenderer.send("preview:back", { id }),
  forwardPreview: (id) => import_electron.ipcRenderer.send("preview:forward", { id }),
  togglePreviewDevTools: (id) => import_electron.ipcRenderer.send("preview:toggle-devtools", { id }),
  zoomPreview: (id, action) => import_electron.ipcRenderer.send("preview:zoom", { id, action }),
  findPreview: (id, text, forward, findNext) => import_electron.ipcRenderer.send("preview:find", { id, text, forward, findNext }),
  stopFindPreview: (id) => import_electron.ipcRenderer.send("preview:stop-find", { id }),
  emulatePreview: (id, width, height) => import_electron.ipcRenderer.send("preview:emulate", { id, width, height, enabled: true }),
  disablePreviewEmulation: (id) => import_electron.ipcRenderer.send("preview:emulate", { id, enabled: false }),
  openPreviewExternal: (id) => import_electron.ipcRenderer.send("preview:open-external", { id }),
  clearPreviewStorage: (id) => import_electron.ipcRenderer.invoke("preview:clear-storage", { id }),
  setPreviewBounds: (props) => import_electron.ipcRenderer.send("preview:bounds", props),
  removePreview: (id) => import_electron.ipcRenderer.send("preview:remove", id),
  reloadPreview: (id) => import_electron.ipcRenderer.send("preview:reload", id)
});
var reportEditableFocus = () => {
  const active = document.activeElement;
  const editable = active instanceof HTMLElement && (active.matches("input, textarea, select") || active.isContentEditable);
  import_electron.ipcRenderer.send("app:editable-focus", editable);
};
document.addEventListener("focusin", reportEditableFocus, true);
document.addEventListener("focusout", () => setTimeout(reportEditableFocus, 0), true);
