import { GitBranchIcon, Trash2Icon } from 'lucide-react'
import useSWR from 'swr'
import { useEffect, useState } from 'react'

import type { FeatureSummaryView } from '../../core/presentation/buildFeatureViews/buildFeatureViews'
import { apiGet, apiPost } from '@agent-center/utils/api/api/api'
import { Button } from '../../components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog'
import { ErrorState, StatusBadge } from '../../components/ui/Ui'
import { Badge } from '../../components/ui/badge'
import { Skeleton } from '../../components/ui/skeleton'
import { WorkspacesSkeletonRows } from '@agent-center/modules/workspace/ui/WorkspacesSkeleton/WorkspacesSkeleton'
import {
  selectWorkspace,
  useWorkspaces,
  type WorkspaceSummary,
} from '@agent-center/modules/workspace/lib/workspaceServers/workspaceServers'
import {
  setActiveWorkspaceId,
  useActiveWorkspaceId,
} from '@agent-center/modules/workspace/lib/workspaceScope/workspaceScope'
import { writeAgentCenterParams } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table'
import { desktopBridge } from '@agent-center/utils/host/host/host'

type FeaturesResponse = { features: FeatureSummaryView[] }

export function FeaturesListPage(props: {
  onOpenFeature: (featureId: string, status: FeatureSummaryView['status']) => void
  onCreateFeature: () => void
  refreshKey?: number
  embedded?: boolean
}) {
  const { data: features } = useSWR<FeaturesResponse>(
    ['/api/features?includeArchived=true', props.refreshKey],
    () => apiGet({ path: '/api/features?includeArchived=true' }),
    { refreshInterval: 5000, revalidateOnFocus: true },
  )
  const { data: workspaces, error, mutate } = useWorkspaces()
  const activeWorkspaceId = useActiveWorkspaceId()
  const [removing, setRemoving] = useState<WorkspaceSummary | null>(null)
  const [removeError, setRemoveError] = useState('')
  const [removeBusy, setRemoveBusy] = useState(false)
  useEffect(() => {
    if (!props.embedded) return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => desktopBridge()?.projectHomeReady())
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [props.embedded])

  if (error && !workspaces)
    return (
      <ErrorState
        message={error instanceof Error ? error.message : String(error)}
        onRetry={() => void mutate()}
      />
    )

  return (
    <div className='flex flex-col gap-6'>
      <h1 className='text-3xl font-medium tracking-tight'>Workspaces</h1>
      <div
        className='overflow-hidden rounded-xl border border-border bg-card'
        aria-busy={!workspaces || !features}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Workspace</TableHead>
              <TableHead>Branch</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>
                <span className='sr-only'>Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!workspaces ? (
              <WorkspacesSkeletonRows rows={5} />
            ) : workspaces.workspaces.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className='text-muted-foreground'>
                  No workspaces available.
                </TableCell>
              </TableRow>
            ) : (
              workspaces.workspaces.map((workspace) => {
                const feature = features?.features.find((item) =>
                  workspace.branch ? item.branches.includes(workspace.branch) : false,
                )
                const openWorkspace = (): void => {
                  void selectWorkspace(workspace)
                  if (feature && workspace.branch === `ac/${feature.id}/feature`) {
                    writeAgentCenterParams(
                      { featureId: feature.id, agentId: null },
                      { replace: true },
                    )
                    props.onOpenFeature(feature.id, feature.status)
                    return
                  }
                  window.location.hash = '#/workspace'
                }
                return (
                  <TableRow
                    key={workspace.id}
                    className='cursor-pointer'
                    onClick={openWorkspace}
                  >
                    <TableCell>
                      <span className='inline-flex items-center gap-2'>
                        <button
                          type='button'
                          className='text-left underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-ring'
                          onClick={(event) => {
                            event.stopPropagation()
                            openWorkspace()
                          }}
                        >
                          {workspace.name}
                        </button>
                        {workspace.id === activeWorkspaceId ? (
                          <Badge variant='secondary'>Current</Badge>
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell>
                      {workspace.branch ? (
                        <span className='inline-flex items-center gap-2 font-mono'>
                          <GitBranchIcon aria-hidden='true' className='size-4' />
                          {workspace.branch}
                        </span>
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell className='whitespace-normal text-muted-foreground'>
                      {features ? (
                        (feature?.description ?? '—')
                      ) : (
                        <Skeleton className='h-4 w-48' />
                      )}
                    </TableCell>
                    <TableCell>
                      {features ? (
                        feature ? (
                          <StatusBadge status={feature.status} />
                        ) : (
                          '—'
                        )
                      ) : (
                        <Skeleton className='h-5 w-16 rounded-full' />
                      )}
                    </TableCell>
                    <TableCell className='text-right'>
                      {!workspace.main ? (
                        <Button
                          variant='ghost'
                          size='icon'
                          aria-label={`Remove ${workspace.name} worktree`}
                          title='Remove worktree'
                          onClick={(event) => {
                            event.stopPropagation()
                            setRemoveError('')
                            setRemoving(workspace)
                          }}
                        >
                          <Trash2Icon />
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
      <AlertDialog
        open={Boolean(removing)}
        onOpenChange={(open) => {
          if (!open && !removeBusy) setRemoving(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove worktree?</AlertDialogTitle>
            <AlertDialogDescription>
              Remove the checkout for {removing?.name} and discard its uncommitted
              changes. Its managed dev server and connected terminals will stop.
              Feature-managed worktrees follow feature cleanup rules. Other branches are
              kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removeError ? (
            <p role='alert' className='text-sm text-destructive'>
              {removeError}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={removeBusy}
              onClick={(event) => {
                event.preventDefault()
                if (!removing) return
                setRemoveBusy(true)
                setRemoveError('')
                void apiPost({
                  path: '/api/project/workspaces/remove',
                  body: { workspaceId: removing.id },
                })
                  .then(async () => {
                    if (activeWorkspaceId === removing.id) setActiveWorkspaceId('main')
                    await mutate()
                    setRemoving(null)
                  })
                  .catch((failure: unknown) =>
                    setRemoveError(
                      failure instanceof Error ? failure.message : String(failure),
                    ),
                  )
                  .finally(() => setRemoveBusy(false))
              }}
            >
              {removeBusy ? 'Removing…' : 'Remove worktree'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
