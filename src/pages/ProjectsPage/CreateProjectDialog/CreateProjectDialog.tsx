import { useEffect, useState, type FormEvent } from 'react'
import { FolderOpenIcon } from 'lucide-react'

import { Alert, AlertDescription } from '../../../components/ui/alert'
import { Button } from '../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '../../../components/ui/field'
import { Input } from '../../../components/ui/input'
import type {
  ProjectCreationResult,
  ProjectDestination,
} from '../../../utils/project/projectCreation/projectCreation'
import { desktopBridge } from '../../../utils/host/host/host'

type CreatedProject = Extract<ProjectCreationResult, { status: 'created' }>['project']
type Failure = Extract<ProjectCreationResult, { status: 'failed' }>

/**
 * The new project's name and location, the destination check as the name is
 * typed, and creating it, with recovery when an earlier attempt stopped part way.
 */
function useProjectCreation(props: {
  open: boolean
  onCreated: (project: CreatedProject) => void
}) {
  const desktop = desktopBridge()
  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [checked, setChecked] = useState<ProjectDestination | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [busy, setBusy] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const recovery = failure?.recovery ?? checked?.recovery
  const isLocked = busy || browsing

  useEffect(() => {
    if (!props.open || !desktop) return
    let active = true
    void desktop
      .projectCreationLocation()
      .then((selected) => {
        if (active) setLocation(selected)
      })
      .catch(() => {
        if (active)
          setFailure({ status: 'failed', error: 'Choose a location to continue.' })
      })
    return () => {
      active = false
    }
  }, [desktop, props.open])

  useEffect(() => {
    if (!props.open || !name.trim() || !location || !desktop || browsing) return
    let active = true
    const timer = window.setTimeout(() => {
      void desktop
        .checkProjectDestination(name)
        .then((result) => {
          if (active) setChecked(result)
        })
        .catch(() => {
          if (active)
            setChecked({ path: '', error: 'The destination could not be checked.' })
        })
    }, 150)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [desktop, name, location, props.open, browsing])

  const browse = async (): Promise<void> => {
    if (!desktop || isLocked) return
    setBrowsing(true)
    try {
      const selected = await desktop.browseProjectCreationLocation()
      if (selected) {
        setChecked(null)
        setFailure(null)
        setLocation(selected)
      }
    } catch {
      setFailure({ status: 'failed', error: 'The location picker could not be opened.' })
    } finally {
      setBrowsing(false)
    }
  }

  const create = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (!desktop || !checked || checked.error || isLocked) return
    setBusy(true)
    setFailure(null)
    try {
      const result = await desktop.createProject(name, Boolean(recovery))
      if (result.status === 'failed') {
        setChecked({ ...checked, recovery: result.recovery })
        setFailure(result)
        return
      }
      setName('')
      setChecked(null)
      props.onCreated(result.project)
    } catch (error) {
      setFailure({
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setBusy(false)
    }
  }

  const changeName = (value: string): void => {
    setName(value)
    setChecked(null)
    setFailure(null)
  }

  const reveal = (): void => {
    void desktop?.revealProjectCreationFolder(name).catch((error: unknown) => {
      setFailure({
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
        reveal: true,
        recovery,
      })
    })
  }

  return {
    name,
    changeName,
    location,
    checked,
    failure,
    busy,
    recovery,
    isLocked,
    browse,
    create,
    reveal,
  }
}

export function CreateProjectDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (project: CreatedProject) => void
}) {
  const {
    name,
    changeName,
    location,
    checked,
    failure,
    busy,
    recovery,
    isLocked,
    browse,
    create,
    reveal,
  } = useProjectCreation({ open: props.open, onCreated: props.onCreated })

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!isLocked) props.onOpenChange(open)
      }}
    >
      <DialogContent className='sm:max-w-lg' showCloseButton={!isLocked}>
        <DialogHeader>
          <DialogTitle>Create project</DialogTitle>
          <DialogDescription>
            Create a local Git repository with starter files for Agent Center.
          </DialogDescription>
        </DialogHeader>
        <form className='flex flex-col gap-4' onSubmit={(event) => void create(event)}>
          <FieldGroup>
            <Field data-invalid={Boolean(checked?.error)}>
              <FieldLabel htmlFor='new-project-name'>Project name</FieldLabel>
              <Input
                id='new-project-name'
                autoFocus
                value={name}
                disabled={isLocked}
                aria-invalid={Boolean(checked?.error)}
                aria-describedby={checked?.error ? 'new-project-error' : undefined}
                onChange={(event) => changeName(event.target.value)}
              />
              {checked?.error ? (
                <FieldError id='new-project-error'>{checked.error}</FieldError>
              ) : null}
            </Field>
            <Field>
              <FieldLabel htmlFor='new-project-location'>Location</FieldLabel>
              <div className='flex gap-2'>
                <Input
                  id='new-project-location'
                  className='min-w-0'
                  value={location}
                  readOnly
                />
                <Button
                  variant='outline'
                  type='button'
                  disabled={isLocked}
                  onClick={() => void browse()}
                >
                  <FolderOpenIcon data-icon='inline-start' />
                  Choose folder
                </Button>
              </div>
              {checked?.path ? (
                <FieldDescription className='break-all'>
                  Project folder: {checked.path}
                </FieldDescription>
              ) : null}
            </Field>
          </FieldGroup>
          {failure || recovery ? (
            <Alert
              variant={failure ? 'destructive' : 'default'}
              role={failure ? 'alert' : 'status'}
            >
              <AlertDescription className='break-words'>
                {failure ? <p>{failure.error}</p> : null}
                {recovery ? (
                  <p>
                    {recovery === 'commit'
                      ? 'The project folder and starter files are on disk. Retry here, or enter the same name and location to resume later.'
                      : 'The project and its first commit are on disk. Retry to add it to Agent Center.'}
                  </p>
                ) : failure?.reveal ? (
                  <p>The incomplete project folder is on disk.</p>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            {failure?.reveal || recovery ? (
              <Button type='button' variant='ghost' disabled={isLocked} onClick={reveal}>
                Reveal folder
              </Button>
            ) : null}
            <Button
              type='button'
              variant='outline'
              disabled={isLocked}
              onClick={() => props.onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type='submit'
              disabled={!checked || Boolean(checked.error) || isLocked}
            >
              {busy
                ? 'Creating…'
                : recovery === 'commit'
                  ? 'Retry initial commit'
                  : recovery === 'register'
                    ? 'Retry adding project'
                    : 'Create project'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
