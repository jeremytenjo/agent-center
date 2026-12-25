import { Button } from '../../../components/ui/button'
import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert'
import { ErrorMessage } from '../../../components/ui/ErrorMessage/ErrorMessage'
import { ErrorState } from '../../../components/ui/Ui'
import { ProjectInitProgress } from '../../../modules/projectSetup/ui/ProjectInitProgress/ProjectInitProgress'
import type { useProjectActions } from '../useProjectActions/useProjectActions'

/** Setup progress, a folder that needs Git, a just-created project and failures. */
export function ProjectNotices(props: {
  actions: ReturnType<typeof useProjectActions>
  loadError: unknown
  /** Loads the project list again after `loadError`. */
  onRetry: () => Promise<unknown>
}) {
  const {
    busy,
    error,
    initProgress,
    setInitProgress,
    createdProject,
    setCreatedProject,
    needsGit,
    setNeedsGit,
    addExisting,
    open,
  } = props.actions
  const { loadError } = props
  return (
    <>
      {initProgress ? (
        <ProjectInitProgress
          progress={initProgress}
          onDismiss={() => setInitProgress(null)}
        />
      ) : null}
      {needsGit ? (
        <NeedsGitAlert
          name={needsGit}
          busy={busy}
          onInitialize={() => void addExisting(true)}
          onCancel={() => setNeedsGit(null)}
        />
      ) : null}
      {createdProject ? (
        <CreatedProjectAlert
          project={createdProject}
          busy={busy}
          onOpen={() =>
            void open({
              key: createdProject.path,
              name: createdProject.name,
              available: true,
              path: createdProject.path,
            })
          }
          onDismiss={() => setCreatedProject(null)}
        />
      ) : null}
      {/* The progress card already shows an add or create failure. */}
      {error && !(initProgress?.error && error.includes(initProgress.error)) ? (
        <ErrorMessage message={error} />
      ) : null}
      {loadError ? (
        <ErrorState
          message={loadError instanceof Error ? loadError.message : String(loadError)}
          onRetry={props.onRetry}
        />
      ) : null}
    </>
  )
}

/** A folder picked without Git waits here for one click on Initialize Git. */
function NeedsGitAlert(props: {
  name: string
  busy: boolean
  onInitialize: () => void
  onCancel: () => void
}) {
  const { busy } = props
  return (
    <Alert>
      <AlertTitle>{props.name} isn’t a Git repository yet</AlertTitle>
      <AlertDescription className='flex flex-col items-start gap-2'>
        <p className='text-pretty'>
          Agent Center uses Git for branches, worktrees, and features. Initialize Git runs
          git init in the folder; your files stay uncommitted.
        </p>
        <div className='flex flex-wrap gap-2'>
          <Button size='sm' disabled={busy} onClick={props.onInitialize}>
            {busy ? 'Opening…' : 'Initialize Git and open'}
          </Button>
          <Button size='sm' variant='ghost' onClick={props.onCancel}>
            Cancel
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  )
}

function CreatedProjectAlert(props: {
  project: { path: string; name: string }
  busy: boolean
  onOpen: () => void
  onDismiss: () => void
}) {
  const { busy } = props
  return (
    <Alert>
      <AlertTitle>Created {props.project.name}</AlertTitle>
      <AlertDescription>
        <div className='flex flex-wrap gap-2'>
          <Button size='sm' disabled={busy} onClick={props.onOpen}>
            {busy ? 'Opening…' : 'Open project'}
          </Button>
          <Button size='sm' variant='ghost' onClick={props.onDismiss}>
            Dismiss
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  )
}

/** Starts the create or add-existing flow the Project Wheel asked this page for. */
