import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ChevronLeftIcon, SaveIcon } from 'lucide-react'

import type { ProjectPanelId } from '../../routing/useHashRoute/useHashRoute'
import { Button } from '../../../components/ui/button'
import { Skeleton } from '../../../components/ui/skeleton'

const PreviewWorkspace = lazy(() =>
  import('../../../modules/workspace/ui/PreviewWorkspace/PreviewWorkspace').then(
    (module) => ({
      default: module.PreviewWorkspace,
    }),
  ),
)
const SourceControlPanel = lazy(() =>
  import('../../../modules/sourceControl/ui/SourceControl/SourceControlPanel').then(
    (module) => ({
      default: module.SourceControlPanel,
    }),
  ),
)
const FilesPanel = lazy(() =>
  import('../../../modules/workspace/ui/FilesPanel/FilesPanel').then((module) => ({
    default: module.FilesPanel,
  })),
)
const FileEdit = lazy(() =>
  import('../../../modules/workspace/ui/FileEdit/FileEdit').then((module) => ({
    default: module.FileEdit,
  })),
)
const TerminalDock = lazy(() =>
  import('../../../modules/workspace/ui/WorkspaceTerminal/TerminalDock').then(
    (module) => ({
      default: module.TerminalDock,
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
const HqAnalytics = lazy(() =>
  import('../../../modules/hq/ui/HqAnalytics/HqAnalytics').then((module) => ({
    default: module.HqAnalytics,
  })),
)
const HandoffsPanel = lazy(() =>
  import('../../../modules/handoffs/ui/HandoffsPanel/HandoffsPanel').then((module) => ({
    default: module.HandoffsPanel,
  })),
)
const ScheduledAgentsPanel = lazy(() =>
  import('../../../modules/scheduledAgents/ui/ScheduledAgentsPanel/ScheduledAgentsPanel').then(
    (module) => ({ default: module.ScheduledAgentsPanel }),
  ),
)
const ContentStudio = lazy(() =>
  import('../../../modules/content/ui/ContentStudio/ContentStudio').then((module) => ({
    default: module.ContentStudio,
  })),
)

function PanelLoadingFallback() {
  return (
    <div
      role='status'
      aria-label='Loading panel'
      className='flex min-h-0 flex-1 flex-col gap-3 p-4'
    >
      <Skeleton className='h-9 w-full rounded-lg' />
      <Skeleton className='h-24 w-full rounded-xl' />
      <Skeleton className='h-24 w-full rounded-xl' />
    </div>
  )
}

function PhoneFilesView() {
  const [openPath, setOpenPath] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const saveRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const onOpenFile = (event: Event): void => {
      const detail = (event as CustomEvent<string>).detail
      if (typeof detail === 'string' && detail) {
        setOpenPath(detail)
        setDirty(false)
      }
    }
    window.addEventListener('workspace-open-file', onOpenFile)
    return () => window.removeEventListener('workspace-open-file', onOpenFile)
  }, [])

  if (openPath) {
    return (
      <div className='flex min-h-0 flex-1 flex-col'>
        <div className='flex shrink-0 items-center justify-between gap-2 border-b border-border px-2 py-1.5'>
          <Button
            variant='ghost'
            size='sm'
            className='h-9 touch-manipulation px-2'
            onClick={() => {
              setOpenPath(null)
              setDirty(false)
            }}
          >
            <ChevronLeftIcon data-icon='inline-start' />
            Files
          </Button>
          <span className='min-w-0 flex-1 truncate text-right font-mono text-xs text-muted-foreground'>
            {openPath}
          </span>
          {dirty ? (
            <Button
              size='sm'
              className='h-9 shrink-0 touch-manipulation'
              onClick={() => saveRef.current?.()}
            >
              <SaveIcon data-icon='inline-start' />
              Save
            </Button>
          ) : null}
        </div>
        <div className='min-h-0 flex-1'>
          <FileEdit
            key={openPath}
            path={openPath}
            onDirtyChange={setDirty}
            saveRef={saveRef}
          />
        </div>
      </div>
    )
  }

  return <FilesPanel />
}

/** Renders one project workspace panel full-width inside the mobile project shell. */
export function PhoneProjectPanel(props: {
  panel: ProjectPanelId
  onOpenFile?: (path: string) => void
}) {
  return (
    <div className='flex min-h-0 flex-1 flex-col overflow-hidden'>
      <Suspense fallback={<PanelLoadingFallback />}>
        {props.panel === 'browser' ? (
          <PreviewWorkspace target={null} request={0} />
        ) : props.panel === 'source-control' ? (
          <SourceControlPanel inline open onOpenChange={() => {}} />
        ) : props.panel === 'files' ? (
          <PhoneFilesView />
        ) : props.panel === 'terminal' ? (
          // Inset so the terminal tabs line up with the section bar above (`px-3`).
          <div className='flex min-h-0 flex-1 flex-col px-1.5'>
            <TerminalDock />
          </div>
        ) : props.panel === 'npm-scripts' ? (
          <WorkspaceNpmScripts />
        ) : props.panel === 'analytics' ? (
          <HqAnalytics />
        ) : props.panel === 'handoffs' ? (
          <HandoffsPanel />
        ) : props.panel === 'scheduled' ? (
          <div className='min-h-0 flex-1 overflow-y-auto'>
            <ScheduledAgentsPanel />
          </div>
        ) : props.panel === 'content-studio' ? (
          <ContentStudio
            workspaceId='main'
            onOpenFile={(path) => {
              props.onOpenFile?.(path)
              requestAnimationFrame(() => {
                window.dispatchEvent(
                  new CustomEvent('workspace-open-file', { detail: path }),
                )
              })
            }}
          />
        ) : null}
      </Suspense>
    </div>
  )
}
