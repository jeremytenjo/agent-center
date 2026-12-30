/** Types of the desktop bridge (`window.agentCenterDesktop`) and the views it reports. */
import type {
  PromotionCandidate,
  PromotionSelection,
} from '../../../core/git/previewPromotion/previewPromotion'
import type { BrowserHistoryEntry } from '../../../modules/browser/lib/browserHistory/browserHistory'
import type { NotificationItem } from '../../../app/shells/NotificationPopover/notificationSources/notificationSources'
import type {
  ProjectCreationResult,
  ProjectDestination,
} from '../../project/projectCreation/projectCreation'
import type {
  ProjectStartup,
  WorkspaceStartupSnapshot,
} from '../../project/projectStartup/projectStartup'

type HostSnapshotView = { commit: string; path: string; createdAt: string }
/** Agent Center Preview runs live from the checkout; Agent Center runs from a snapshot of main. */
export type AgentCenterBuild = 'dev' | 'everyday'
/** An update of Agent Center, prepared in the background. */
export type HostUpdatePhase =
  | { phase: 'idle' }
  | { phase: 'preparing' }
  | { phase: 'waiting'; reason: string }
  | { phase: 'failed'; message: string }
export type HostUpdateSummary = {
  from: string | null
  to: string
  changes: { commit: string; subject: string }[]
  total: number
}
export type HostUpdateLog = {
  startedAt: string
  summary?: HostUpdateSummary
  finishedAt?: string
  ok?: boolean
  message?: string
  lines: string[]
}
export type HostView =
  | {
      available: false
      isHostProject: false
      runningFromSnapshot: false
      build?: AgentCenterBuild
    }
  | {
      available: true
      build?: AgentCenterBuild
      repo: string
      runningFromSnapshot: boolean
      isHostProject: boolean
      current: HostSnapshotView | null
      previous: HostSnapshotView | null
      latestCommit: string | null
      behind: number
      updateAvailable: boolean
      promotion?: {
        main: string
        candidates: PromotionCandidate[]
        summary?: HostUpdateSummary
      }
      /** A newer snapshot is ready; Agent Center restarts into it when no agent runs. */
      restartPending?: boolean
      /** An update is being prepared, by this app, Agent Center Preview or the CLI. */
      preparing?: boolean
      update?: HostUpdatePhase
      /** The latest update's output; mirrors desktop/hostUpdateLog. */
      updateLog?: HostUpdateLog | null
    }

export type SystemPermissionStatus = {
  supported: boolean
  screen: 'granted' | 'denied' | 'not-determined' | 'restricted' | 'unknown'
  accessibility: boolean
}

declare global {
  interface Window {
    agentCenterDesktop?: {
      isMac: boolean
      connectPublishingOAuth?: (input: unknown) => Promise<unknown>
      confirmPublishing?: (input: unknown) => Promise<unknown>
      /** Opens a folder picker for the portfolio website; resolves to null when cancelled. */
      choosePublishingFolder?: () => Promise<string | null>
      gmailStatus?: () => Promise<{
        connected: boolean
        mode?: 'cli' | 'oauth'
        cli?: 'antigravity' | 'gog' | 'gws' | 'gmail'
        binaryPath?: string
        account?: string
        email?: string
        clientId?: string
        connectedAt?: string
        detectedClis?: {
          cli: 'antigravity' | 'gog' | 'gws' | 'gmail'
          label: string
          binaryPath?: string
          note: string
        }[]
      }>
      connectGmailCli?: (input: {
        cli: 'antigravity' | 'gog' | 'gws' | 'gmail'
        binaryPath?: string
        account?: string
      }) => Promise<{ connected: boolean; cli: string; connectedAt: string }>
      connectGmail?: (input: { clientId: string; clientSecret?: string }) => Promise<{
        connected?: boolean
        cancelled?: boolean
        email?: string
        clientId?: string
        connectedAt?: string
      }>
      cancelGmailConnect?: () => Promise<{ cancelled: boolean }>
      testGmail?: () => Promise<{ ok: boolean; email: string }>
      disconnectGmail?: () => Promise<{ connected: boolean }>
      /** Initiative decisions through the trusted desktop host (see desktop/handoffControl). */
      controlInitiative?: (input: unknown) => Promise<unknown>
      isAlwaysOnTop: () => Promise<boolean>
      toggleAlwaysOnTop: () => Promise<boolean>
      /** Narrows the window to the agents rail while Chat View is on. */
      setChatView?: (
        request: { enabled: false } | { enabled: true; width: number },
      ) => Promise<void>
      /** This project's saved Chat View, read once when the page loads. */
      savedChatView?: () => boolean
      /** Saves Chat View for this project. */
      saveChatView?: (enabled: boolean) => Promise<void>
      /** The panel tabs this project hides. */
      savedHiddenPanels?: () => string[]
      /** Saves the panel tabs this project hides. */
      saveHiddenPanels?: (hiddenPanels: string[]) => Promise<void>
      /** macOS Screen Recording and Accessibility access, which agents inherit. */
      systemPermissions?: () => Promise<SystemPermissionStatus>
      /** Shows the macOS prompt, or opens its System Settings pane once answered. */
      requestSystemPermission?: (
        permission: 'screen' | 'accessibility',
      ) => Promise<SystemPermissionStatus>
      /** Bring the app window and its UI web contents forward. */
      focusWindow?: () => void
      shareFile?: (file: { filename: string; bytes: ArrayBuffer }) => Promise<void>
      showTitleBarMenu?: (props: {
        pinned?: boolean
        chatView?: boolean
        agentsOpen?: boolean
        panelTabs?: boolean
        phoneQr?: boolean
      }) => void
      reloadHost?: () => void
      onTitleBarMenuAction?: (callback: (action: string) => void) => () => void
      projectBootstrap?: () => Promise<ProjectStartup | null>
      saveProjectStartup?: (snapshot: WorkspaceStartupSnapshot) => Promise<void>
      loadLayout: (
        scope?:
          | 'preview'
          | 'workspace'
          | 'sections'
          | 'terminal'
          | {
              scope: 'workspace' | 'sections' | 'terminal'
              workspaceId: string
            },
      ) => Promise<unknown>
      saveLayout: (
        layout: unknown,
        scope?:
          | 'preview'
          | 'workspace'
          | 'sections'
          | 'terminal'
          | {
              scope: 'workspace' | 'sections' | 'terminal'
              workspaceId: string
            },
      ) => Promise<void>
      onLayoutChanged?: (
        callback: (event: {
          scope: string
          workspaceId?: string
          layout: unknown
        }) => void,
      ) => () => void
      projectLogo?: () => Promise<{ favicon?: string; logoPath?: string }>
      listProjects: (options?: { logos?: boolean; counts?: boolean }) => Promise<{
        projects: {
          name: string
          path: string
          available: boolean
          favicon?: string
          logoPath?: string
          pinned?: boolean
          runningCount?: number
          unreadCount?: number
        }[]
      }>
      projectHomeReady: () => void
      /** Every registered project's inbox, newest first, tagged with project names. */
      listNotifications?: (props: {
        includeArchived: boolean
        refresh: boolean
      }) => Promise<{
        notifications: NotificationItem[]
        unreadCount: number
        errors: { projectName: string; message: string }[]
      }>
      archiveNotifications?: (props: {
        archived: boolean
        items?: { projectPath: string; id: string }[]
      }) => Promise<void>
      /** Marks entries read; without `items`, every inbox entry. */
      markNotificationsRead?: (props: {
        items?: { projectPath: string; id: string }[]
      }) => Promise<void>
      /** Shows the notification's agent, switching projects when needed. */
      openNotification?: (notification: NotificationItem) => Promise<void>
      /** A notification opened while its project was loading, once it has loaded. */
      takePendingNotification?: () => Promise<NotificationItem | null>
      onNotificationsChanged?: (callback: () => void) => () => void
      onNotificationOpen?: (
        callback: (notification: NotificationItem) => void,
      ) => () => void
      setProjectLogoPath: (path: string) => Promise<{ logoPath: string }>
      setProjectPinned: (path: string, pinned: boolean) => Promise<{ pinned: boolean }>
      /**
       * Focus the project's window, or open one. With `keepCaller` the calling
       * window keeps its page and stays open.
       */
      openProject: (path: string, options?: { keepCaller?: boolean }) => Promise<void>
      projectCreationLocation: () => Promise<string>
      browseProjectCreationLocation: () => Promise<string | null>
      checkProjectDestination: (name: string) => Promise<ProjectDestination>
      createProject: (name: string, retry: boolean) => Promise<ProjectCreationResult>
      revealProjectCreationFolder: (name: string) => Promise<void>
      showProjects: () => Promise<void>
      removeProject: () => Promise<{ removed: string }>
      revealProject: (relativePath?: string) => Promise<void>
      /** The pinned Agent Center snapshot the host runs from, for the Agent Center project. */
      hostStatus?: () => Promise<HostView>
      /**
       * Prepares a snapshot of local main in the background. Agent Center
       * restarts into it once no agent runs; Agent Center Preview only prepares it.
       */
      updateHost?: (selection?: PromotionSelection) => Promise<unknown>
      /** The menu bar Promote item asks this window to open the Promote review. */
      onOpenPromotion?: (callback: () => void) => () => void
      /** Restores the previous snapshot and restarts; refused while an agent runs. */
      rollbackHost?: () => Promise<unknown>
      /** Starts a Database Update Agent conversation in the Agent Center project. */
      startDatabaseAgent?: () => Promise<{ conversationId: string }>
      /** The conversation the host started for this window, taken once. */
      takePendingConversation?: () => Promise<string | null>
      /** HQ asks the global Personal Assistant about this project, or one of its pages. */
      askPersonalAssistant?: (ask: {
        pageId?: string
        pageTitle?: string
      }) => Promise<{ conversationId: string }>
      /** The Personal Assistant conversation HQ started, taken once by the Projects window. */
      takePendingPersonalAssistant?: () => Promise<string | null>
      onPersonalAssistantPending?: (callback: () => void) => () => void
      onConversationPending?: (callback: () => void) => () => void
      onBrowserAgentAction?: (callback: (action: { tabId: string }) => void) => () => void
      /** The Project Wheel settings and whether its shortcut is registered. */
      projectWheelSettings?: () => Promise<unknown>
      saveProjectWheelSettings?: (settings: unknown) => Promise<unknown>
      /** Whether Agent Center keeps the Mac awake while it runs. */
      keepAwakeStatus?: () => Promise<unknown>
      saveKeepAwakeSettings?: (settings: unknown) => Promise<unknown>
      /** Checks with `pmset -g assertions` that macOS lists the assertion. */
      validateKeepAwake?: () => Promise<unknown>
      phoneAccessStatus?: () => Promise<unknown>
      savePhoneAccessSettings?: (settings: unknown) => Promise<unknown>
      pairPhone?: () => Promise<unknown>
      openPhoneUrl?: (url: string) => Promise<void>
      revokePhone?: (id: string) => Promise<unknown>
      /** Whether the Project Wheel asked the Projects page to start a new project, taken once. */
      takeNewProjectRequest?: () => Promise<'create' | 'add-existing' | null>
      onNewProjectRequest?: (callback: () => void) => () => void
      chooseProject: () => Promise<
        | import('../../../../desktop/projects/projectChooser/projectChooser').ChooseProjectResult
        | void
      >
      /** Runs git init in the folder Add existing project just picked, then opens it. */
      initGitAndOpenProject?: () => Promise<void>
      /** Steps of adding or creating a project, while it initializes. */
      onProjectInitProgress?: (
        callback: (
          progress: import('../../project/projectInitialization/projectInitialization').ProjectInitProgress,
        ) => void,
      ) => () => void
      createPreview: (props: { id: string; url: string }) => Promise<void>
      loadBrowserHistory: () => Promise<{ entries: BrowserHistoryEntry[] }>
      loadBrowserFavorites: () => Promise<{ entries: BrowserHistoryEntry[] }>
      setBrowserFavorite: (
        entry: BrowserHistoryEntry,
        favorite: boolean,
      ) => Promise<{ entries: BrowserHistoryEntry[] }>
      loadBrowserProfiles?: () => Promise<{
        activeProfileId: string
        profiles: { id: string; name: string }[]
      }>
      selectBrowserProfile?: (profileId: string) => Promise<{
        activeProfileId: string
        profiles: { id: string; name: string }[]
      }>
      createBrowserProfile?: (
        name: string,
        select?: boolean,
      ) => Promise<{
        profile: { id: string; name: string }
        snapshot: { activeProfileId: string; profiles: { id: string; name: string }[] }
      }>
      deleteBrowserProfile?: (profileId: string) => Promise<{
        activeProfileId: string
        profiles: { id: string; name: string }[]
      }>
      onBrowserProfilesChanged?: (callback: (snapshot: unknown) => void) => () => void
      capturePreview: (id: string) => Promise<string>
      showPreviewPageMenu: (id: string, position?: { x: number; y: number }) => void
      onPreviewMenuAction: (
        callback: (action: { id: string; action: string }) => void,
      ) => () => void
      recordBrowserHistory: (entry: BrowserHistoryEntry) => Promise<void>
      onPreviewMetadata: (callback: (metadata: PreviewMetadata) => void) => () => void
      onPreviewState: (callback: (state: PreviewState) => void) => () => void
      onPreviewFindRequest: (callback: (request: { id: string }) => void) => () => void
      onPreviewFocusAddress: (callback: (request: { id: string }) => void) => () => void
      onPreviewNewTabRequest: (callback: (request: { id: string }) => void) => () => void
      /**
       * A page in `openerId` opened a popup (OAuth) or a link; add it as tab
       * `panelId`. `background` (Cmd-click) adds it without activating it.
       */
      onPreviewPopupTab?: (
        callback: (request: {
          openerId: string
          panelId: string
          url: string
          background?: boolean
        }) => void,
      ) => () => void
      /** An agent opened a Browser panel tab; the active workspace adds it as tab `panelId`. */
      onPreviewAgentTab?: (
        callback: (request: { panelId: string; url: string }) => void,
      ) => () => void
      /** An agent asked to reveal and activate Browser panel tab `tabId`. */
      onPreviewFocusTab?: (callback: (request: { tabId: string }) => void) => () => void
      /** The page closed itself (`window.close()`); close its tab. */
      onPreviewClosed?: (callback: (request: { id: string }) => void) => () => void
      onPreviewCloseTabRequest: (
        callback: (request: { id: string }) => void,
      ) => () => void
      onPreviewReopenTab: (callback: (request?: { id?: string }) => void) => () => void
      onPreviewCycleSectionTab: (
        callback: (direction: 'next' | 'previous', request?: { id?: string }) => void,
      ) => () => void
      onCloseActiveTab: (callback: () => void) => () => void
      onOpenNpmScriptsRequest: (callback: (request: { id: string }) => void) => () => void
      onOpenFileSearchRequest: (callback: () => void) => () => void
      navigatePreview: (id: string, url: string) => Promise<void>
      backPreview: (id: string) => void
      forwardPreview: (id: string) => void
      togglePreviewDevTools: (id: string) => void
      zoomPreview: (id: string, action: 'in' | 'out' | 'reset') => void
      findPreview: (id: string, text: string, forward: boolean, findNext: boolean) => void
      stopFindPreview: (id: string) => void
      emulatePreview: (id: string, width: number, height: number) => void
      disablePreviewEmulation: (id: string) => void
      openPreviewExternal: (id: string) => void
      clearPreviewStorage: (id: string) => Promise<void>
      setPreviewBounds: (props: {
        id: string
        bounds: { x: number; y: number; width: number; height: number }
        visible: boolean
        /** Hidden because its tab was switched away; another preview may replace it. */
        handoff?: boolean
      }) => void
      removePreview: (id: string) => void
      reloadPreview: (id: string) => void
    }
  }
}

export type PreviewMetadata = { id: string; title?: string; favicon?: string }
export type PreviewState = {
  id: string
  url: string
  canGoBack: boolean
  canGoForward: boolean
  loading: boolean
  devToolsOpen: boolean
}
