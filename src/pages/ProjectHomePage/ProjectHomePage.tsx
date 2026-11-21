import { useState } from 'react'
import useSWR from 'swr'
import { FolderGit2Icon, GitBranchIcon, PlusIcon } from 'lucide-react'

import { NewFeatureDialog } from '../../components/NewFeatureDialog/NewFeatureDialog'
import { Button } from '../../components/ui/button'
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
  const { data: projects } = useSWR(
    'desktop:projects',
    async () => (await window.agentCenterDesktop?.listProjects()) ?? { projects: [] },
  )
  const favicon = projects?.projects.find(
    (project) =>
      project.path === data?.workspaces.find((workspace) => workspace.main)?.path,
  )?.favicon

  return (
    <div className='min-h-screen bg-background text-foreground'>
      <header className='border-b border-border'>
        <div className='flex w-full flex-wrap items-center justify-between gap-4 px-6 py-5'>
          <nav aria-label='Breadcrumb' className='flex items-center gap-3'>
            <img src='/agent-center-logo.png' alt='' className='size-7' />
            <button
              type='button'
              onClick={props.onProjects}
              className='rounded-sm hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring'
            >
              Home
            </button>
            <span aria-hidden='true'>/</span>
            <span aria-current='page'>{data?.name ?? 'Project'}</span>
          </nav>
          <div className='flex items-center gap-3'>
            <Button onClick={() => setCreateOpen(true)}>
              <PlusIcon data-icon='inline-start' />
              New feature
            </Button>
            <Button
              variant='ghost'
              size='icon'
              aria-label='Project settings'
              title='Project settings'
              onClick={props.onSettings}
            >
              {favicon ? (
                <img
                  src={favicon}
                  alt=''
                  className='size-full rounded-md object-contain'
                />
              ) : (
                <FolderGit2Icon />
              )}
            </Button>
          </div>
        </div>
      </header>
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
