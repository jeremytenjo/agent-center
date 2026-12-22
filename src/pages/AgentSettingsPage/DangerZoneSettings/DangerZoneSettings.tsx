import { useState } from 'react'
import useSWR from 'swr'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardFooterActions,
  CardFooterHint,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import { apiGet } from '@agent-center/utils/api/api/api'
import { desktopBridge } from '@agent-center/utils/host/host/host'

export function DangerZoneSettings() {
  const { data: workspaces } = useSWR<{
    workspaces: { path: string; main: boolean }[]
  }>('/api/project/workspaces', (path: string) =>
    apiGet<{ workspaces: { path: string; main: boolean }[] }>({ path }),
  )
  const { data: projects } = useSWR('desktop:projects', async () =>
    desktopBridge()?.listProjects(),
  )
  const projectPath = workspaces?.workspaces.find((workspace) => workspace.main)?.path
  const project = projects?.projects.find((item) => item.path === projectPath)
  const [open, setOpen] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState('')
  const desktop = Boolean(desktopBridge())

  return (
    <Card className='border-destructive/40'>
      <CardHeader>
        <CardTitle>Remove project</CardTitle>
        <CardDescription className='text-pretty'>
          Remove this project from Agent Center. Its folder, Git history, features, and
          local Agent Center state stay on disk, so you can add it again later.
        </CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col gap-2'>
        <p className='truncate font-mono text-sm text-muted-foreground'>
          {project?.path ?? projectPath ?? 'Loading project…'}
        </p>
        {error ? (
          <p role='alert' className='text-sm text-destructive'>
            {error}
          </p>
        ) : null}
      </CardContent>
      <CardFooter>
        <CardFooterHint>
          {desktop
            ? 'You return to the projects list after removing it.'
            : 'Removing projects is available in the desktop app.'}
        </CardFooterHint>
        <CardFooterActions>
          <AlertDialog
            open={open}
            onOpenChange={(next) => {
              if (removing) return
              setOpen(next)
              if (next) setError('')
            }}
          >
            <AlertDialogTrigger asChild>
              <Button size='sm' variant='destructive' disabled={!desktop || !project}>
                Remove Project
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Remove {project?.name ?? 'this project'}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Agent Center stops listing this project and closes it. Nothing is
                  deleted from disk.
                </AlertDialogDescription>
              </AlertDialogHeader>
              {error ? (
                <p role='alert' className='text-sm text-destructive'>
                  {error}
                </p>
              ) : null}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant='destructive'
                  disabled={removing}
                  onClick={(event) => {
                    event.preventDefault()
                    setRemoving(true)
                    setError('')
                    void desktopBridge()
                      ?.removeProject()
                      .catch((failure: unknown) => {
                        setError(
                          failure instanceof Error ? failure.message : String(failure),
                        )
                        setRemoving(false)
                      })
                  }}
                >
                  {removing ? 'Removing…' : 'Remove Project'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardFooterActions>
      </CardFooter>
    </Card>
  )
}
