import { type IDockviewPanelProps } from 'dockview-react'
import { NativePreview } from '../../../../modules/workspace/ui/PreviewWorkspace/NativePreview'
import {
  ProcessLogsCard,
  type ProcessLogStep,
} from '../../../../modules/workspace/ui/ProcessLogsCard/ProcessLogsCard'
import { ProjectPreviewEmpty } from '../ProjectPreviewEmpty/ProjectPreviewEmpty'
import { MAIN_WORKSPACE_ID } from '../../../../modules/workspace/lib/workspaceScope/workspaceScope'
import { WebsiteToolbar } from '../../WebsiteToolbar'
import { type PreviewStatus } from '../../utils/previewScript'
import { NewTabFavorites } from '../NewTabFavorites/NewTabFavorites'
import { desktopBridge } from '../../../../utils/host/host/host'
import { PreviewUnavailable } from '../PreviewUnavailable/PreviewUnavailable'
import type { ReactNode, RefObject } from 'react'
import type { WebsiteParams } from '../WebsitePanel'
import type { usePreviewConfig } from '../usePreviewConfig/usePreviewConfig'

export function PreviewBooting(props: {
  workspaceName?: string
  previewCommand: string
  bootLines: string[]
  actions: ReactNode
}) {
  const { workspaceName, previewCommand, bootLines } = props
  return (
    <div className='flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground'>
      <p className='text-balance'>Starting the {workspaceName} development server…</p>
      <ProcessLogsCard
        label='Development server output'
        steps={[
          {
            id: 'run',
            text: previewCommand
              ? `Running ${previewCommand}`
              : 'Running the dev command',
            state: 'running',
          },
        ]}
        output={bootLines}
        actions={props.actions}
      />
    </div>
  )
}

/** The live preview: the desktop browser view with its toolbar, or an iframe on the web. */
export function PreviewSurface(props: {
  panel: IDockviewPanelProps<WebsiteParams>
  previewId: string
  initialUrl: string
  visible: boolean
  mainFavoriteUrl?: string
  frame: RefObject<HTMLIFrameElement | null>
}) {
  const { previewId, visible, frame } = props
  const { api, params } = props.panel
  const initialUrl = { current: props.initialUrl }
  const setMetadata = ({ title, favicon }: { title?: string; favicon?: string }) => {
    if (title?.trim() && title !== 'about:blank' && !params.project)
      api.setTitle(title.trim())
    if (favicon !== undefined) {
      try {
        const icon = new URL(favicon)
        if (!['http:', 'https:', 'data:'].includes(icon.protocol)) return
        api.updateParameters({ ...api.getParameters(), favicon: icon.href })
      } catch {
        api.updateParameters({ ...api.getParameters(), favicon: undefined })
      }
    }
  }
  return (
    <div data-website-panel={previewId} className='flex size-full min-h-0 flex-col'>
      {desktopBridge() ? (
        <WebsiteToolbar
          previewId={previewId}
          initialUrl={params.url}
          mainFavoriteUrl={props.mainFavoriteUrl}
        />
      ) : null}
      <div className='flex min-h-0 flex-1'>
        {desktopBridge() && params.url === 'about:blank' ? (
          <NewTabFavorites previewId={previewId} />
        ) : null}
        {desktopBridge() ? (
          <div
            className={
              params.url === 'about:blank' ? 'hidden' : 'flex min-h-0 min-w-0 flex-1'
            }
          >
            <NativePreview
              id={previewId}
              url={params.project ? params.url : initialUrl.current}
              visible={visible && params.url !== 'about:blank'}
              retainOnUnmount
              onMetadata={setMetadata}
            />
          </div>
        ) : (
          <iframe
            ref={frame}
            title={api.title}
            src={params.url}
            className='size-full border-0'
            onLoad={(event) => {
              try {
                const document = event.currentTarget.contentDocument
                if (!document) return
                if (document.title.trim() && !params.project)
                  api.setTitle(document.title.trim())
                const icon = document.querySelector<HTMLLinkElement>('link[rel~="icon"]')
                api.updateParameters({
                  ...api.getParameters(),
                  favicon: icon?.href ?? new URL('/favicon.ico', params.url).href,
                })
              } catch {
                // Cross-origin frames do not expose their page metadata.
              }
            }}
          />
        )}
      </div>
    </div>
  )
}

/** The preview is not answering: setup, checking progress, or why it is unavailable. */
export function PreviewNotRunning(props: {
  panelWorkspaceId?: string
  status: PreviewStatus
  config: ReturnType<typeof usePreviewConfig>
  steps: ProcessLogStep[]
  bootLines: string[]
  url: string
  devMessage?: string
  previewStartError: string | null
  devRunning: boolean
  restartButton: ReactNode
  runButton: ReactNode
  onRunScript: (script: string) => void
  onRestart: () => void
}) {
  const { status, bootLines, previewStartError, devRunning } = props
  const { previewConfigured, previewScriptFix, previewCommand, previewSetupError } =
    props.config
  const runSelectedScript = props.onRunScript
  const workspaceId = props.panelWorkspaceId
  const isWorktree = Boolean(workspaceId && workspaceId !== MAIN_WORKSPACE_ID)
  if (
    !isWorktree &&
    (previewConfigured === false || (previewScriptFix && !previewScriptFix.current))
  )
    return (
      <ProjectPreviewEmpty
        scripts={previewScriptFix?.scripts}
        onSaved={runSelectedScript}
      />
    )
  return (
    <div className='flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground'>
      {status === 'checking' || (!isWorktree && previewConfigured === null) ? (
        <>
          <p>Checking project preview…</p>
          <ProcessLogsCard
            label='Preview check progress'
            steps={props.steps}
            output={bootLines}
            actions={props.restartButton}
          />
        </>
      ) : (
        <PreviewUnavailable
          isWorktree={isWorktree}
          url={props.url}
          devMessage={props.devMessage}
          previewCommand={previewCommand}
          previewSetupError={previewSetupError}
          previewStartError={previewStartError}
          previewScriptFix={previewScriptFix}
          devRunning={devRunning}
          runButton={props.runButton}
          onRunScript={runSelectedScript}
          onRestart={props.onRestart}
        />
      )}
    </div>
  )
}
