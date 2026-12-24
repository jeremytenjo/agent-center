import { useContext, useRef, useState, useSyncExternalStore } from 'react'
import { type IDockviewPanelProps } from 'dockview-react'
import { PortConflictNotice } from '../../../modules/workspace/ui/PortConflictNotice/PortConflictNotice'
import { useProjectConfigFileChange } from '../../../utils/project/useProjectConfigFileChange/useProjectConfigFileChange'
import { workspaceHasNpmScriptRun } from '../../../modules/workspace/lib/npmScriptRuns/npmScriptRuns'
import {
  getTerminalActivitySnapshot,
  subscribeTerminalActivity,
} from '../../../modules/workspace/lib/terminalActivity/terminalActivity'
import { moveMainPreviewPort } from '../../../modules/workspace/lib/workspaceServers/workspaceServers'
import {
  MAIN_WORKSPACE_ID,
  useActiveWorkspaceId,
} from '../../../modules/workspace/lib/workspaceScope/workspaceScope'
import {
  getPreviewTerminalOutputSnapshot,
  subscribePreviewTerminalOutput,
} from '../../../modules/workspace/lib/previewTerminalOutput/previewTerminalOutput'
import { savePreviewScript } from '../../../modules/workspace/lib/savePreviewScript/savePreviewScript'
import { PreviewCommandButton } from './PreviewCommandButton/PreviewCommandButton'
import {
  MainPreviewFavoriteContext,
  WorkspaceIdentityContext,
  previewIdFor,
} from '../workspaceDockContext'
import {
  useManualPreviewEffects,
  useManualPreviewState,
  usePreviewConfig,
  usePreviewPanelSync,
} from './usePreviewConfig/usePreviewConfig'
import {
  usePreviewProbe,
  usePreviewRefreshEvent,
} from './usePreviewProbe/usePreviewProbe'
import {
  previewCheckSteps,
  previewPanelActions,
} from './utils/previewPanelActions/previewPanelActions'
import {
  PreviewBooting,
  PreviewNotRunning,
  PreviewSurface,
} from './WebsitePanelViews/WebsitePanelViews'

export type WebsiteParams = {
  url: string
  project?: boolean
  favicon?: string
  pinned?: boolean
  /** The selected worktree whose dev server is booting. */
  starting?: boolean
  /** Why the worktree's dev server is not serving, when it failed. */
  devMessage?: string
  workspaceId?: string
  workspaceName?: string
}
export { WebsiteTab } from './WebsiteTab/WebsiteTab'

export function WebsitePanel(props: IDockviewPanelProps<WebsiteParams>) {
  const workspaceId = useContext(WorkspaceIdentityContext)
  const activeWorkspaceId = useActiveWorkspaceId()
  const mainFavorite = useContext(MainPreviewFavoriteContext)
  const initialUrl = useRef(props.params.url)
  const workspaceKey = props.params.workspaceId ?? 'main'
  const activities = useSyncExternalStore(
    subscribeTerminalActivity,
    getTerminalActivitySnapshot,
    getTerminalActivitySnapshot,
  )
  const devRunning =
    workspaceHasNpmScriptRun(workspaceKey) ||
    activities.some(
      (activity) => activity.workspaceId === workspaceKey && activity.longRunning,
    )
  const devStarting = props.params.starting === true
  const manual = useManualPreviewState()
  const { previewStartError } = manual
  const previewBooting =
    (devStarting || manual.manualPreviewStarting) && !previewStartError
  const previewOutput = useSyncExternalStore(
    subscribePreviewTerminalOutput,
    getPreviewTerminalOutputSnapshot,
    getPreviewTerminalOutputSnapshot,
  )
  const bootLines = previewOutput[workspaceKey] ?? []
  const workspaceName = props.params.workspaceName ?? props.api.title
  const [attempt, setAttempt] = useState(0)
  const recheckConfig = () => {
    if (props.params.project && workspaceId === MAIN_WORKSPACE_ID)
      setAttempt((value) => value + 1)
  }
  useProjectConfigFileChange('package.json', recheckConfig)
  useProjectConfigFileChange('agent-center.config.ts', recheckConfig)
  const config = usePreviewConfig({
    project: props.params.project,
    url: props.params.url,
    workspaceId,
    activeWorkspaceId,
    attempt,
  })
  const { previewScript, previewCommand, projectScripts } = config
  const { visible } = usePreviewPanelSync({
    api: props.api,
    project: props.params.project,
    workspaceId,
  })
  const { status, conflict, setConflict, openedAnyway, setOpenedAnyway } =
    usePreviewProbe({
      project: props.params.project,
      url: props.params.url,
      workspaceId,
      attempt,
      previewBooting,
      devRunning,
    })
  useManualPreviewEffects({ manual, status, workspaceKey })
  const { frame } = usePreviewRefreshEvent({
    panelId: props.api.id,
    status,
    workspaceId,
    retry: () => setAttempt((value) => value + 1),
  })
  const { restartPreview, runSelectedScript } = previewPanelActions({
    workspaceId,
    config,
    manual,
    retry: () => setAttempt((value) => value + 1),
  })
  const isMainPreview = workspaceId === MAIN_WORKSPACE_ID && props.params.project === true
  const commandButton = (mode: 'run' | 'restart') => (
    <PreviewCommandButton
      scripts={isMainPreview ? projectScripts : []}
      current={previewScript}
      command={previewCommand}
      mode={mode}
      onRun={restartPreview}
      onRunScript={async (script) => {
        if (script !== previewScript) await savePreviewScript({ script })
        runSelectedScript(script)
      }}
    />
  )
  if (previewBooting && status !== 'running') {
    return (
      <PreviewBooting
        workspaceName={workspaceName}
        previewCommand={previewCommand}
        bootLines={bootLines}
        actions={commandButton('restart')}
      />
    )
  }
  if (status !== 'running') {
    return (
      <PreviewNotRunning
        panelWorkspaceId={props.params.workspaceId}
        status={status}
        config={config}
        steps={previewCheckSteps({
          isMain: workspaceId === MAIN_WORKSPACE_ID,
          previewCommand: config.previewCommand,
          previewSetupError: config.previewSetupError,
          devRunning,
          previewUrl: props.params.url,
        })}
        bootLines={bootLines}
        url={props.params.url}
        devMessage={props.params.devMessage}
        previewStartError={previewStartError}
        devRunning={devRunning}
        restartButton={commandButton('restart')}
        runButton={commandButton('run')}
        onRunScript={runSelectedScript}
        onRestart={restartPreview}
      />
    )
  }
  if (conflict && openedAnyway !== props.params.url) {
    return (
      <PortConflictNotice
        conflict={conflict}
        onMove={async (port) => {
          await moveMainPreviewPort(port)
          setConflict(null)
        }}
        onOpenAnyway={() => setOpenedAnyway(props.params.url)}
        onRetry={() => setAttempt((value) => value + 1)}
      />
    )
  }
  const previewId = previewIdFor({ workspaceId, panelId: props.api.id })
  return (
    <PreviewSurface
      panel={props}
      previewId={previewId}
      initialUrl={initialUrl.current}
      visible={visible}
      mainFavoriteUrl={mainFavorite?.url}
      frame={frame}
    />
  )
}
