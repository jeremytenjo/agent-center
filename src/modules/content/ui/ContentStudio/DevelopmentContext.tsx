import { Button } from '../../../../components/ui/button'
import { WaypointsIcon } from 'lucide-react'
import { Skeleton } from '../../../../components/ui/skeleton'
import { EmptyState } from '../../../../components/ui/Ui'
import { StudioConfirm, StudioError } from './StudioControls'
import { type StudioProject } from './studioApi'
import { useDevelopmentContext } from './useDevelopmentContext/useDevelopmentContext'
import type { ContextRow } from './useDevelopmentContext/useDevelopmentContext'
import { ContextDetailPanel } from './ContextDetailPanel/ContextDetailPanel'
import { CreateContextDialog } from './CreateContextDialog/CreateContextDialog'
import { ContextSnapshotDialog } from './ContextSnapshotDialog/ContextSnapshotDialog'

export type DevelopmentContextProps = {
  active: boolean
  projectId?: string
  currentProjectId?: string
  projects: StudioProject[]
  featureId?: string
  conversationId?: string
  onGenerate?: (context: ContextRow) => void
}

export function DevelopmentContext(props: DevelopmentContextProps) {
  const contextState = useDevelopmentContext(props)
  const {
    selected,
    setSelected,
    confirmation,
    setConfirmation,
    setCreateOpen,
    setForm,
    busy,
    error,
    setError,
    status,
    setStatus,
    list,
    detail,
    targetProject,
  } = contextState
  return (
    <div className='flex flex-col gap-3 p-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h2 className='font-medium'>Development Context</h2>
        <div className='flex gap-2'>
          <Button
            size='sm'
            variant='outline'
            onClick={() => {
              void list.mutate()
              void detail.mutate()
            }}
          >
            Refresh list
          </Button>
          <Button
            size='sm'
            disabled={!targetProject || busy}
            onClick={() => setCreateOpen(true)}
          >
            New context
          </Button>
        </div>
      </div>
      {!targetProject && (
        <p className='text-xs text-muted-foreground'>
          Select a project to create a development context.
        </p>
      )}
      <StudioError error={list.error ?? detail.error ?? error} />
      {status && (
        <p role='status' className='text-muted-foreground'>
          {status}
        </p>
      )}
      {list.data && !list.data.contexts.length && !selected && (
        <EmptyState
          icon={<WaypointsIcon />}
          title='No development contexts'
          body='Create a context to collect feature, conversation or Git evidence.'
        />
      )}
      <div className='grid gap-3 @2xl:grid-cols-[minmax(12rem,1fr)_minmax(0,2fr)]'>
        <div className='flex flex-col gap-1'>
          {list.isLoading && (
            <div
              className='flex flex-col gap-1'
              aria-label='Loading development contexts'
            >
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className='flex flex-col gap-1.5 px-2 py-2'>
                  <Skeleton className='h-4 w-3/4' />
                  <Skeleton className='h-3 w-1/2' />
                </div>
              ))}
            </div>
          )}
          {list.data?.contexts.map((item) => (
            <Button
              key={item.projectId + item.id}
              variant={
                selected?.id === item.id && selected.projectId === item.projectId
                  ? 'secondary'
                  : 'ghost'
              }
              className='h-auto min-w-0 justify-start px-2 py-2 text-left whitespace-normal'
              onClick={() => {
                setSelected(item)
                setError(undefined)
                setStatus('')
                setForm({
                  featureId: '',
                  conversationId: props.conversationId ?? '',
                  conversationFeature: '',
                  revision: '',
                })
              }}
            >
              <span className='min-w-0 break-words'>
                {item.title}
                <span className='block text-xs text-muted-foreground'>
                  {item.featureId ?? 'Standalone'} · {item.id}
                </span>
              </span>
            </Button>
          ))}
          {list.data?.truncated && (
            <p className='text-xs text-muted-foreground'>
              Showing up to 100 contexts per project. Narrow the scope to inspect a
              specific feature or conversation.
            </p>
          )}
          {list.data?.diagnostics.map((item, index) => (
            <p key={index} className='text-xs text-muted-foreground'>
              {item.message}
            </p>
          ))}
        </div>
        {selected && (
          <ContextDetailPanel
            contextState={contextState}
            selected={selected}
            onGenerate={props.onGenerate}
            currentProjectId={props.currentProjectId}
          />
        )}
      </div>
      <CreateContextDialog contextState={contextState} featureId={props.featureId} />
      <ContextSnapshotDialog contextState={contextState} />
      <StudioConfirm confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  )
}
