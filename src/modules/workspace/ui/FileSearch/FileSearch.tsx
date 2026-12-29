import { useEffect, useId, useState } from 'react'
import useSWR from 'swr'
import { FileIcon, SearchIcon } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Input } from '../../../../components/ui/input'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { cn } from 'cn'
import { apiGet, apiUrl } from '../../../../utils/api/api/api'
import { getProjectMedia } from '../../../../utils/project/projectMedia/projectMedia'
import {
  scopedProjectPath,
  useActiveWorkspaceId,
} from '../../lib/workspaceScope/workspaceScope'
import { rankFileSearch } from './rankFileSearch'
import { FileTypeFilters } from './FileTypeFilters/FileTypeFilters'

/** A thumbnail for image files, the file icon for everything else. */
function FileResultIcon(props: { path: string; workspaceId: string }) {
  const [failed, setFailed] = useState(false)
  const image = getProjectMedia({ path: props.path }).media?.kind === 'image'
  // Same 32px slot as a thumbnail, so every file name starts at one edge.
  if (!image || failed)
    return (
      <span
        aria-hidden='true'
        className='flex size-8 shrink-0 items-center justify-center'
      >
        <FileIcon />
      </span>
    )
  return (
    <img
      src={apiUrl(
        scopedProjectPath(
          `/api/project/media?path=${encodeURIComponent(props.path)}`,
          props.workspaceId,
        ),
      )}
      alt=''
      aria-hidden='true'
      loading='lazy'
      decoding='async'
      onError={() => setFailed(true)}
      className='size-8 shrink-0 rounded-md bg-muted/60 object-contain'
    />
  )
}

/** One file in the results: its icon, name and folder. */
function FileSearchResult(props: {
  id: string
  path: string
  active: boolean
  workspaceId: string
  onHover: () => void
  onSelect: () => void
}) {
  const { path } = props
  const name = path.split('/').pop() ?? path
  const directory = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
  return (
    <Button
      id={props.id}
      type='button'
      role='option'
      aria-selected={props.active}
      tabIndex={-1}
      variant='ghost'
      size='sm'
      title={path}
      className={cn(
        'h-auto w-full items-start justify-start whitespace-normal rounded-md py-1.5 font-normal',
        props.active && 'bg-accent',
      )}
      onMouseEnter={props.onHover}
      onClick={props.onSelect}
    >
      <FileResultIcon path={path} workspaceId={props.workspaceId} />
      <span className='flex min-w-0 flex-1 flex-col items-start gap-0.5'>
        <span className='w-full break-all text-left leading-tight'>{name}</span>
        {directory ? (
          <span className='w-full truncate text-left text-xs leading-tight text-muted-foreground'>
            {directory}
          </span>
        ) : null}
      </span>
    </Button>
  )
}

export function FileSearch(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (path: string) => void
  workspaceId?: string
  accept?: (path: string) => boolean
}) {
  const workspaceId = useActiveWorkspaceId()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const [type, setType] = useState<string | null>(null)
  const prefix = `file-search-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const { data, error, isLoading } = useSWR<{ files: string[]; truncated: boolean }>(
    props.open
      ? scopedProjectPath('/api/project/file-search', props.workspaceId ?? workspaceId)
      : null,
    (path: string) => apiGet<{ files: string[]; truncated: boolean }>({ path }),
    { revalidateOnMount: true },
  )
  const { files: results, types } = rankFileSearch({
    files: (data?.files ?? []).filter((file) => !props.accept || props.accept(file)),
    query,
    ...(type ? { type } : {}),
  })
  const active = Math.min(selected, Math.max(0, results.length - 1))
  useEffect(() => {
    if (!props.open) {
      setQuery('')
      setSelected(0)
      setType(null)
    }
  }, [props.open])
  useEffect(() => {
    document.getElementById(`${prefix}-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active, prefix, results.length])
  const select = (path: string): void => {
    props.onOpenChange(false)
    props.onSelect(path)
  }
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        className='top-[18%] w-full max-w-2xl translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-2xl'
        showCloseButton={false}
      >
        <DialogTitle className='sr-only'>Open file</DialogTitle>
        <DialogDescription className='sr-only'>
          Search project files by name or path.
        </DialogDescription>
        <div className='flex items-center gap-2 border-b border-border px-3'>
          <SearchIcon className='size-4 shrink-0 text-muted-foreground' />
          <Input
            autoFocus
            aria-label='Search files'
            role='combobox'
            aria-autocomplete='list'
            aria-expanded='true'
            aria-controls={`${prefix}-list`}
            aria-activedescendant={results.length ? `${prefix}-${active}` : undefined}
            placeholder='Search files by name or path'
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelected(0)
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                if (results.length)
                  setSelected((current) =>
                    event.key === 'ArrowDown'
                      ? (Math.min(current, results.length - 1) + 1) % results.length
                      : (Math.min(current, results.length - 1) - 1 + results.length) %
                        results.length,
                  )
              } else if (event.key === 'Enter' && results[active]) {
                event.preventDefault()
                select(results[active])
              }
            }}
            className='h-11 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0'
          />
        </div>
        {data ? (
          <FileTypeFilters
            types={types}
            selected={type}
            onSelect={(next) => {
              setType(next)
              setSelected(0)
            }}
          />
        ) : null}
        <div
          id={`${prefix}-list`}
          role='listbox'
          aria-label='Files'
          className='max-h-80 overflow-y-auto p-1'
        >
          {isLoading ? (
            <p className='px-3 py-4 text-sm text-muted-foreground'>Loading files…</p>
          ) : error ? (
            <div className='p-2'>
              <ErrorMessage message='Could not load project files.' />
            </div>
          ) : results.length === 0 ? (
            <p className='px-3 py-4 text-sm text-muted-foreground'>No matching files.</p>
          ) : (
            results.map((path, index) => (
              <FileSearchResult
                key={path}
                id={`${prefix}-${index}`}
                path={path}
                active={index === active}
                workspaceId={props.workspaceId ?? workspaceId}
                onHover={() => setSelected(index)}
                onSelect={() => select(path)}
              />
            ))
          )}
        </div>
        {data?.truncated ? (
          <p className='border-t border-border px-3 py-2 text-xs text-muted-foreground'>
            Showing a limited file index.
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
