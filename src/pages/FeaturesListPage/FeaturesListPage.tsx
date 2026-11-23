import { GitBranchIcon } from 'lucide-react'
import useSWR from 'swr'
import { useEffect } from 'react'

import type { FeatureSummaryView } from '../../core/presentation/buildFeatureViews/buildFeatureViews'
import { apiGet } from '../../utils/api'
import { ErrorState, StatusBadge } from '../../components/ui/Ui'
import { Badge } from '../../components/ui/badge'
import { Skeleton } from '../../components/ui/skeleton'
import { selectWorkspace, useWorkspaces } from '../../lib/workspaceServers'
import { useActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'
import { writeAgentCenterParams } from '../../lib/agentFeatureUrl'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table'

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
  useEffect(() => {
    if (!props.embedded || (!workspaces && !error)) return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => window.agentCenterDesktop?.projectHomeReady())
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [props.embedded, workspaces, error])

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
      <div className='overflow-hidden rounded-xl border border-border bg-card'>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Workspace</TableHead>
              <TableHead>Branch</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!workspaces ? (
              <TableRow>
                <TableCell colSpan={4}>
                  <Skeleton className='h-5 w-40' />
                </TableCell>
              </TableRow>
            ) : workspaces.workspaces.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className='text-muted-foreground'>
                  No workspaces available.
                </TableCell>
              </TableRow>
            ) : (
              workspaces.workspaces.map((workspace) => {
                const feature = features?.features.find((item) =>
                  workspace.branch ? item.branches.includes(workspace.branch) : false,
                )
                return (
                  <TableRow key={workspace.id}>
                    <TableCell>
                      <span className='inline-flex items-center gap-2'>
                        <button
                          type='button'
                          className='text-left underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-ring'
                          onClick={() => {
                            void selectWorkspace(workspace)
                            if (
                              feature &&
                              workspace.branch === `fm/${feature.id}/feature`
                            ) {
                              writeAgentCenterParams(
                                { featureId: feature.id, agentId: null },
                                { replace: true },
                              )
                              props.onOpenFeature(feature.id, feature.status)
                            } else {
                              window.location.hash = '#/workspace'
                            }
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
                      {feature?.description ?? '—'}
                    </TableCell>
                    <TableCell>
                      {feature ? <StatusBadge status={feature.status} /> : '—'}
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
