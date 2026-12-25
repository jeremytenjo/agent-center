import { useEffect, useState } from 'react'
import useSWR from 'swr'
import useSWRSubscription from 'swr/subscription'
import {
  PROJECT_FILE_CHANGES_KEY,
  subscribeProjectFileChanges,
} from '../../lib/workspaceProjectFile/workspaceProjectFile'
import {
  scopedProjectPath,
  useActiveWorkspaceId,
} from '../../lib/workspaceScope/workspaceScope'
import { ChevronRightIcon } from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../components/ui/collapsible'
import { apiGet } from '../../../../utils/api/api/api'
import { usePhoneLayout } from '../../../../utils/host/host/usePhoneLayout'
import { cn } from 'cn'

type Entry = {
  name: string
  path: string
  type: 'file' | 'directory'
  ignored: boolean
}
function Directory(props: { path: string }) {
  const workspaceId = useActiveWorkspaceId()
  const { data, error, mutate } = useSWR<{ entries: Entry[] }>(
    scopedProjectPath(
      `/api/project/files?path=${encodeURIComponent(props.path)}`,
      workspaceId,
    ),
    (path: string) => apiGet<{ entries: Entry[] }>({ path }),
  )
  // A file created, removed, or renamed outside Agent Center changes a listing.
  const { data: changedFiles } = useSWRSubscription(
    PROJECT_FILE_CHANGES_KEY,
    subscribeProjectFileChanges,
  )
  useEffect(() => {
    if (changedFiles?.structural) void mutate()
  }, [changedFiles, mutate])
  if (error)
    return (
      <div className='px-3 py-2'>
        <ErrorMessage
          size='sm'
          message='Could not load files.'
          actions={
            <Button
              type='button'
              size='sm'
              variant='outline'
              onClick={() => void mutate()}
            >
              Retry
            </Button>
          }
        />
      </div>
    )
  if (!data)
    return <div className='px-3 py-2 text-xs text-muted-foreground'>Loading files…</div>
  if (!data.entries.length)
    return <div className='px-3 py-2 text-xs text-muted-foreground'>No files</div>
  return (
    <div className='flex flex-col'>
      {data.entries.map((entry) => (
        <TreeEntry key={entry.path} entry={entry} />
      ))}
    </div>
  )
}
function TreeEntry(props: { entry: Entry }) {
  const [open, setOpen] = useState(false)
  const phone = usePhoneLayout()
  if (props.entry.type === 'file')
    return (
      <Button
        variant='ghost'
        size='sm'
        className={cn(
          'w-full touch-manipulation justify-start rounded-none font-normal',
          phone && 'h-10 text-sm',
          props.entry.ignored && 'text-muted-foreground hover:text-muted-foreground',
        )}
        title={
          props.entry.ignored ? `${props.entry.path} (ignored by Git)` : props.entry.path
        }
        onClick={() => {
          window.dispatchEvent(
            new CustomEvent('workspace-show-panel', { detail: 'main' }),
          )
          window.dispatchEvent(
            new CustomEvent('workspace-open-file', { detail: props.entry.path }),
          )
        }}
      >
        <span aria-hidden='true' className='size-3.5 shrink-0' />
        <span className='truncate'>{props.entry.name}</span>
        {props.entry.ignored ? <span className='sr-only'> (ignored by Git)</span> : null}
      </Button>
    )
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button
          variant='ghost'
          size='sm'
          className={cn(
            'group w-full touch-manipulation justify-start rounded-none font-normal',
            phone && 'h-10 text-sm',
            props.entry.ignored && 'text-muted-foreground hover:text-muted-foreground',
          )}
          title={
            props.entry.ignored
              ? `${props.entry.path} (ignored by Git)`
              : props.entry.path
          }
        >
          <ChevronRightIcon className={open ? 'rotate-90' : ''} />
          <span className='truncate'>{props.entry.name}</span>
          {props.entry.ignored ? (
            <span className='sr-only'> (ignored by Git)</span>
          ) : null}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className='ml-4 border-l border-border pl-1'>
          <Directory path={props.entry.path} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
export function FilesPanel() {
  return (
    <div className='h-full overflow-auto py-2'>
      <Directory path='' />
    </div>
  )
}
