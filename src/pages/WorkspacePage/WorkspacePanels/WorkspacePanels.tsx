import { lazy } from 'react'
import {
  BarChart3Icon,
  CalendarClockIcon,
  GlobeIcon,
  FolderIcon,
  ListChecksIcon,
  LayersIcon,
  SettingsIcon,
  PenLineIcon,
  MailIcon,
} from 'lucide-react'
import { TerminalDock } from '../../../modules/workspace/ui/WorkspaceTerminal/TerminalDock'
import { TerminalTabTitle } from '../../../modules/workspace/ui/WorkspaceTerminal/TerminalTabTitle/TerminalTabTitle'
import type { DockableWorkspacePanel } from '../../../modules/workspace/ui/DockableWorkspace/DockableWorkspace'
import { SourceControlTabTitle } from '../../../modules/sourceControl/ui/SourceControl/SourceControlTabTitle'
import { HandoffsTabTitle } from '../../../modules/handoffs/ui/HandoffsPanel/HandoffsTabTitle/HandoffsTabTitle'
import { PanelTitle } from '../../../components/ui/PanelTitle/PanelTitle'
import { HANDOFFS_PANEL_ID } from '../../../modules/handoffs/lib/handoffsPanel/handoffsPanel'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../../components/ui/dialog'
import type { useWorkspaces } from '../../../modules/workspace/lib/workspaceServers/workspaceServers'
import { setActiveWorkspaceId } from '../../../modules/workspace/lib/workspaceScope/workspaceScope'
import { StatusBadge } from '../../../components/ui/Ui'
import { FeatureDetailSkeleton } from '../../FeatureDetailPage/FeatureDetailSkeleton/FeatureDetailSkeleton'
import type { AgentSettingsTab } from '../../AgentSettingsPage/AgentSettingsPage'
import {
  WorkspaceBrowser,
  type WorkspaceFileRequest,
} from '../WorkspaceBrowser/WorkspaceBrowser'
import { TerminalWorkspaceSkeleton } from '../TerminalWorkspaceSkeleton/TerminalWorkspaceSkeleton'
import { WorkspaceFeaturePanel } from '../WorkspaceFeaturePanel/WorkspaceFeaturePanel'
import type { useWorkspaceShortcuts } from '../useWorkspaceShortcuts/useWorkspaceShortcuts'
import type {
  useWorkspaceFeatureRoute,
  WorkspaceFeatureRoute,
} from '../useWorkspaceFeatureRoute/useWorkspaceFeatureRoute'
import { HqTabTitle } from '../../../modules/hq/ui/HqTabTitle/HqTabTitle'

const ContentStudio = lazy(() =>
  import('../../../modules/content/ui/ContentStudio/ContentStudio').then((module) => ({
    default: module.ContentStudio,
  })),
)
const FileSearch = lazy(() =>
  import('../../../modules/workspace/ui/FileSearch/FileSearch').then((module) => ({
    default: module.FileSearch,
  })),
)
const FilesPanel = lazy(() =>
  import('../../../modules/workspace/ui/FilesPanel/FilesPanel').then((module) => ({
    default: module.FilesPanel,
  })),
)
const HandoffsPanel = lazy(() =>
  import('../../../modules/handoffs/ui/HandoffsPanel/HandoffsPanel').then((module) => ({
    default: module.HandoffsPanel,
  })),
)
const HqPanel = lazy(() =>
  import('../../../modules/hq/ui/HqPanel/HqPanel').then((module) => ({
    default: module.HqPanel,
  })),
)
const ScheduledAgentsPanel = lazy(() =>
  import('../../../modules/scheduledAgents/ui/ScheduledAgentsPanel/ScheduledAgentsPanel').then(
    (module) => ({ default: module.ScheduledAgentsPanel }),
  ),
)
const HqAnalytics = lazy(() =>
  import('../../../modules/hq/ui/HqAnalytics/HqAnalytics').then((module) => ({
    default: module.HqAnalytics,
  })),
)
const EmailClient = lazy(() =>
  import('../../../modules/email/ui/EmailClient/EmailClient').then((module) => ({
    default: module.EmailClient,
  })),
)
const SourceControlPanel = lazy(() =>
  import('../../../modules/sourceControl/ui/SourceControl/SourceControlPanel').then(
    (module) => ({
      default: module.SourceControlPanel,
    }),
  ),
)
const WorkspaceNpmScripts = lazy(() =>
  import('../../../modules/workspace/ui/WorkspaceNpmScripts/WorkspaceNpmScripts').then(
    (module) => ({
      default: module.WorkspaceNpmScripts,
    }),
  ),
)
const AgentSettingsPage = lazy(() =>
  import('../../AgentSettingsPage/AgentSettingsPage').then((module) => ({
    default: module.AgentSettingsPage,
  })),
)

/** Where every panel but the Browser opens first: a background tab beside it. */
const besideBrowser = {
  defaultPosition: { referencePanel: 'main', direction: 'within' },
  inactive: true,
} satisfies Partial<DockableWorkspacePanel>

type FeatureState = ReturnType<typeof useWorkspaceFeatureRoute>

/** The feature panel for the open feature route, or its skeleton while workspaces load. */
export function workspaceFeaturePanel(props: {
  featureRoute: FeatureState['featureRoute']
  selectedFeature: FeatureState['selectedFeature']
  requestedRoute?: WorkspaceFeatureRoute
  featurePending: boolean
  refreshKey: number
  onRefresh: () => void
  onProject: () => void
  navigate: (props: { to: string }) => void
}): DockableWorkspacePanel | null {
  const { featureRoute, selectedFeature, featurePending } = props
  return featureRoute
    ? {
        id: 'feature',
        title: (
          <PanelTitle icon={LayersIcon} label='Feature'>
            {selectedFeature ? (
              <StatusBadge status={selectedFeature.feature.summary.status} />
            ) : null}
          </PanelTitle>
        ),
        label: 'Feature',
        ...besideBrowser,
        content: (
          <WorkspaceFeaturePanel
            route={featureRoute}
            refreshKey={props.refreshKey}
            onRefresh={props.onRefresh}
            onProject={props.onProject}
            navigate={props.navigate}
          />
        ),
      }
    : featurePending
      ? {
          id: 'feature',
          title: 'Feature',
          ...besideBrowser,
          content: (
            <div className='p-6'>
              <FeatureDetailSkeleton
                tab={
                  props.requestedRoute?.name === 'feature'
                    ? props.requestedRoute.tab
                    : (props.requestedRoute?.from ?? 'summary')
                }
              />
            </div>
          ),
        }
      : null
}

/** The project tools that take nothing from the workspace: Handoffs to Email. */
function projectToolPanels(): DockableWorkspacePanel[] {
  return [
    {
      id: HANDOFFS_PANEL_ID,
      title: <HandoffsTabTitle />,
      label: 'Handoffs',
      mountOnFirstShow: true,
      scrollable: false,
      content: <HandoffsPanel />,
      ...besideBrowser,
    },
    {
      id: 'hq',
      title: <HqTabTitle />,
      label: 'HQ',
      mountOnFirstShow: true,
      scrollable: false,
      content: <HqPanel />,
      ...besideBrowser,
    },
    {
      id: 'scheduled',
      title: <PanelTitle icon={CalendarClockIcon} label='Scheduled' />,
      label: 'Scheduled',
      mountOnFirstShow: true,
      content: <ScheduledAgentsPanel />,
      ...besideBrowser,
    },
    {
      id: 'analytics',
      title: <PanelTitle icon={BarChart3Icon} label='Analytics' />,
      label: 'Analytics',
      mountOnFirstShow: true,
      scrollable: false,
      content: <HqAnalytics />,
      ...besideBrowser,
    },
    {
      id: 'email',
      title: <PanelTitle icon={MailIcon} label='Email' />,
      label: 'Email',
      mountOnFirstShow: true,
      scrollable: false,
      content: <EmailClient compact />,
      ...besideBrowser,
    },
  ]
}

/** Every workspace panel, in the order the tab menu lists them. */
export function workspacePanels(props: {
  workspaces: ReturnType<typeof useWorkspaces>['data']
  workspacesError: unknown
  workspaceId: string
  visitedWorkspaces: string[]
  mainAppUrl: string
  projectFavicon?: string
  devError: string | null
  fileRequest: WorkspaceFileRequest | null
  setFileRequest: (
    update: (current: WorkspaceFileRequest | null) => WorkspaceFileRequest | null,
  ) => void
  featurePanel: DockableWorkspacePanel | null
  diffRequest: { path: string; id: number } | null
  openFileInBrowser: (path: string) => void
  settingsTab: AgentSettingsTab
}): DockableWorkspacePanel[] {
  const { workspaces, workspacesError, workspaceId, visitedWorkspaces } = props
  const { devError, fileRequest, setFileRequest, featurePanel, diffRequest } = props
  const { openFileInBrowser, settingsTab } = props
  return [
    {
      id: 'main',
      title: <PanelTitle icon={GlobeIcon} label='Browser' />,
      label: 'Browser',
      scrollable: false,
      content: (
        <WorkspaceBrowser
          workspaces={workspaces}
          workspacesError={workspacesError}
          workspaceId={workspaceId}
          visitedWorkspaces={visitedWorkspaces}
          mainAppUrl={props.mainAppUrl}
          projectFavicon={props.projectFavicon}
          devError={devError}
          fileRequest={fileRequest}
          onFileRequestHandled={(id) =>
            setFileRequest((current) => (current?.id === id ? null : current))
          }
        />
      ),
    },
    ...(featurePanel ? [featurePanel] : []),
    {
      id: 'terminal',
      title: <TerminalTabTitle />,
      label: 'Terminal',
      scrollable: false,
      content: workspaces ? (
        <TerminalDock key={workspaceId} />
      ) : (
        <TerminalWorkspaceSkeleton />
      ),
      ...besideBrowser,
    },
    {
      id: 'files',
      title: <PanelTitle icon={FolderIcon} label='Files' />,
      label: 'Files',
      mountOnFirstShow: true,
      content: <FilesPanel key={workspaceId} />,
      ...besideBrowser,
    },
    ...projectToolPanels(),
    {
      id: 'source-code',
      title: <SourceControlTabTitle />,
      label: 'Source Code',
      mountOnFirstShow: true,
      content: (
        <SourceControlPanel
          key={workspaceId}
          inline
          open
          onOpenChange={() => {}}
          diffRequest={diffRequest}
        />
      ),
      ...besideBrowser,
    },
    {
      id: 'npm-scripts',
      title: <PanelTitle icon={ListChecksIcon} label='NPM Scripts' />,
      label: 'NPM Scripts',
      mountOnFirstShow: true,
      content: <WorkspaceNpmScripts key={workspaceId} />,
      ...besideBrowser,
    },
    {
      id: 'content-studio',
      title: <PanelTitle icon={PenLineIcon} label='Content Studio' />,
      label: 'Content Studio',
      mountOnFirstShow: true,
      content: (
        <ContentStudio
          workspaceId={workspaceId}
          onOpenFile={(path) => {
            if (workspaceId !== 'main') setActiveWorkspaceId('main')
            openFileInBrowser(path)
          }}
        />
      ),
      ...besideBrowser,
      scrollable: false,
    },
    {
      id: 'settings',
      title: <PanelTitle icon={SettingsIcon} label='Project Settings' />,
      label: 'Project Settings',
      mountOnFirstShow: true,
      content: <AgentSettingsPage tab={settingsTab} />,
      ...besideBrowser,
    },
  ]
}

export function WorkspaceDialogs(props: {
  shortcuts: ReturnType<typeof useWorkspaceShortcuts>
  openFileInBrowser: (path: string) => void
}) {
  const { shortcuts, openFileInBrowser } = props
  return (
    <>
      <Dialog open={shortcuts.npmScriptsOpen} onOpenChange={shortcuts.setNpmScriptsOpen}>
        <DialogContent className='flex h-[min(70vh,620px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl'>
          <DialogTitle className='sr-only'>NPM scripts</DialogTitle>
          <DialogDescription className='sr-only'>
            Select a script to run it in a terminal tab.
          </DialogDescription>
          <WorkspaceNpmScripts
            runOnSelect
            onRun={() => shortcuts.setNpmScriptsOpen(false)}
          />
        </DialogContent>
      </Dialog>
      {shortcuts.fileSearchOpen && (
        <FileSearch
          open={shortcuts.fileSearchOpen}
          onOpenChange={shortcuts.setFileSearchOpen}
          onSelect={openFileInBrowser}
        />
      )}
    </>
  )
}
