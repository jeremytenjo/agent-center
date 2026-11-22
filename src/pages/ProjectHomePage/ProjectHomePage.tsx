import { useState } from 'react'
import useSWR from 'swr'
import { GitBranchIcon } from 'lucide-react'

import { NewFeatureDialog } from '../../components/NewFeatureDialog/NewFeatureDialog'
import { ProjectHeader } from '../../components/ProjectHeader/ProjectHeader'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table'
import { apiGet } from '../../utils/api'

type Workspaces = {
  name: string
  workspaces: {
    path: string
    name: string
    branch: string | null
    main: boolean
    lastModified: string | null
  }[]
}

export function ProjectHomePage(props: {
  onProjects: () => void
  onWorkspace: () => void
  onSettings: () => void
  onFeature: (featureId: string) => void
}) {
  const { data, error } = useSWR<Workspaces>('/api/project/workspaces', (path: string) =>
    apiGet<Workspaces>({ path }),
  )
  useSWR<{ root: string }>('/api/health', (path: string) =>
    apiGet<{ root: string }>({ path }),
  )
  const [createOpen, setCreateOpen] = useState(false)
  return (
    <div className='min-h-screen bg-background text-foreground'>
      <ProjectHeader
        current='workspace'
        onProjects={props.onProjects}
        onHome={props.onWorkspace}
        onNewFeature={() => setCreateOpen(true)}
        onSettings={props.onSettings}
      />
      <main className='flex w-full flex-col gap-7 px-6 py-10'>
        <div className='flex flex-col gap-2'>
          <h1 className='text-3xl font-medium tracking-tight'>Workspaces</h1>
          <p className='text-sm text-muted-foreground'>Project workspaces</p>
        </div>
        {error ? (
          <p role='alert' className='text-sm text-destructive'>
            Could not load workspaces: {error.message}
          </p>
        ) : !data ? (
          <p role='status' className='text-sm text-muted-foreground'>
            Loading workspaces…
          </p>
        ) : (
          <div className='overflow-hidden rounded-xl border border-border bg-card'>
            <Table>
              <TableHeader className='bg-muted/50'>
                <TableRow>
                  <TableHead className='px-4'>Name</TableHead>
                  <TableHead className='w-48 px-4'>Last modified</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.workspaces.map((workspace) => (
                  <TableRow key={workspace.path}>
                    <TableCell className='p-0'>
                      <button
                        type='button'
                        className='flex w-full items-center gap-2 px-4 py-5 text-left disabled:cursor-not-allowed disabled:opacity-60'
                        disabled={!workspace.main}
                        onClick={props.onWorkspace}
                      >
                        <span>{workspace.name}</span>
                        <span className='flex items-center gap-1 text-xs text-muted-foreground'>
                          <GitBranchIcon className='size-3' />
                          {workspace.branch ?? 'Detached'}
                        </span>
                        {!workspace.main ? (
                          <span className='text-xs text-muted-foreground'>
                            Opening worktrees coming soon
                          </span>
                        ) : null}
                      </button>
                    </TableCell>
                    <TableCell className='px-4 text-muted-foreground'>
                      {workspace.lastModified
                        ? new Date(workspace.lastModified).toLocaleDateString()
                        : '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </main>
      <NewFeatureDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={props.onFeature}
      />
    </div>
  )
}
