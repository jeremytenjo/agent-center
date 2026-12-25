import { WorkspaceDock } from '../WorkspaceDock'
import { ErrorMessage } from '../../../components/ui/ErrorMessage/ErrorMessage'
import { Skeleton } from '../../../components/ui/skeleton'
import { cn } from 'cn'
import type { WorkspacesResponse } from '../../../modules/workspace/lib/workspaceServers/workspaceServers'

export type WorkspaceFileRequest = { path: string; id: number }

export type WorkspaceBrowserProps = {
  workspaces: WorkspacesResponse | undefined
  workspacesError: unknown
  workspaceId: string
  /** Workspaces opened in this session; each keeps its dock mounted while hidden. */
  visitedWorkspaces: string[]
  mainAppUrl: string
  projectFavicon: string | undefined
  devError: string | null
  fileRequest: WorkspaceFileRequest | null
  onFileRequestHandled: (id: number) => void
}

/** The Browser panel: one dock per visited workspace, with only the active one shown. */
export function WorkspaceBrowser(props: WorkspaceBrowserProps) {
  const { workspaces } = props
  return (
    <div className='flex h-full min-h-0 min-w-0 flex-col'>
      {!workspaces &&
        (props.workspacesError ? (
          <div className='p-4'>
            <ErrorMessage message='Could not load the browser workspace.' />
          </div>
        ) : (
          <BrowserWorkspaceSkeleton />
        ))}
      {(workspaces?.workspaces ?? [])
        .filter(
          (workspace) =>
            props.visitedWorkspaces.includes(workspace.id) ||
            workspace.id === props.workspaceId,
        )
        .map((workspace) => {
          const active = workspace.id === props.workspaceId
          const error = active ? props.devError : null
          return (
            <div
              key={workspace.id}
              hidden={!active}
              className={cn('min-h-0 flex-1', active ? 'flex flex-col' : 'hidden')}
            >
              <WorkspaceDock
                active={active}
                projectName={workspace.name}
                mainProjectUrl={workspaces?.baseUrl || props.mainAppUrl}
                mainProjectName={workspaces?.name ?? 'Project'}
                projectUrl={
                  (workspace.main ? workspaces?.baseUrl : workspace.dev?.url) ||
                  props.mainAppUrl
                }
                projectFavicon={props.projectFavicon}
                workspaceId={workspace.id}
                workspaceName={workspace.name}
                projectStarting={!workspace.main && !workspace.dev && !error}
                projectMessage={workspace.dev?.message ?? error ?? undefined}
                fileRequest={active ? props.fileRequest : null}
                onFileRequestHandled={props.onFileRequestHandled}
              />
            </div>
          )
        })}
    </div>
  )
}

function BrowserWorkspaceSkeleton() {
  return (
    <div
      role='status'
      aria-label='Loading browser workspace'
      className='flex min-h-0 flex-1 flex-col'
    >
      <div className='flex h-9 shrink-0 items-center gap-2 border-b border-border px-3'>
        <Skeleton className='h-5 w-28 rounded-md' />
        <Skeleton className='h-5 w-24 rounded-md' />
      </div>
      <div className='flex h-10 shrink-0 items-center gap-2 border-b border-border px-3'>
        <Skeleton className='size-6 rounded-md' />
        <Skeleton className='size-6 rounded-md' />
        <Skeleton className='h-7 flex-1 rounded-md' />
      </div>
      <div className='min-h-0 flex-1 p-3'>
        <Skeleton className='size-full rounded-lg' />
      </div>
    </div>
  )
}
