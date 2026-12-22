import useSWR from 'swr'
import { ChevronRightIcon, FileIcon, FolderIcon } from 'lucide-react'
import { Button } from '@agent-center/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@agent-center/components/ui/dropdown-menu'
import { apiGet } from '@agent-center/utils/api/api/api'
import { cn } from 'cn'
import {
  scopedProjectPath,
  useActiveWorkspaceId,
} from '../../lib/workspaceScope/workspaceScope'

type Entry = { name: string; path: string; type: 'file' | 'directory' }
function DirectoryItems(props: { path: string; currentPath: string }) {
  const workspaceId = useActiveWorkspaceId()
  const { data, error } = useSWR<{ entries: Entry[] }>(
    scopedProjectPath(
      `/api/project/files?path=${encodeURIComponent(props.path)}`,
      workspaceId,
    ),
    (path: string) => apiGet<{ entries: Entry[] }>({ path }),
  )
  if (error) return <DropdownMenuItem disabled>Could not load files</DropdownMenuItem>
  if (!data) return <DropdownMenuItem disabled>Loading…</DropdownMenuItem>
  if (!data.entries.length)
    return <DropdownMenuItem disabled>Empty folder</DropdownMenuItem>
  return data.entries.map((entry) =>
    entry.type === 'directory' ? (
      <DropdownMenuSub key={entry.path}>
        <DropdownMenuSubTrigger>
          <FolderIcon className='size-4 shrink-0 text-muted-foreground' />
          <span className='truncate'>{entry.name}</span>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className='max-h-80 max-w-80 overflow-y-auto'>
          <DirectoryItems path={entry.path} currentPath={props.currentPath} />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    ) : (
      <DropdownMenuItem
        key={entry.path}
        className={cn(entry.path === props.currentPath && 'bg-muted')}
        onSelect={() =>
          window.dispatchEvent(
            new CustomEvent('workspace-open-file', { detail: entry.path }),
          )
        }
      >
        <FileIcon className='size-4 shrink-0 text-muted-foreground' />
        <span className='truncate'>{entry.name}</span>
      </DropdownMenuItem>
    ),
  )
}

export function FileBreadcrumbs(props: { path: string }) {
  const segments = props.path.split('/').filter(Boolean)
  return (
    <nav aria-label='File path' className='min-w-0 overflow-x-auto'>
      <ol className='flex w-max items-center gap-1 whitespace-nowrap text-xs text-muted-foreground'>
        {segments.map((segment, index) => (
          <li key={`${index}-${segment}`} className='flex items-center gap-1'>
            {index > 0 ? (
              <ChevronRightIcon aria-hidden='true' className='size-3 shrink-0' />
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant='breadcrumb'
                  size='xs'
                  className={cn(
                    'h-6 px-1 font-normal',
                    index === segments.length - 1 && 'text-foreground',
                  )}
                  aria-label={`Browse siblings of ${segment}`}
                  aria-current={index === segments.length - 1 ? 'page' : undefined}
                  title={segment}
                >
                  {segment}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align='start'
                className='max-h-80 max-w-80 overflow-y-auto'
              >
                <DirectoryItems
                  path={segments.slice(0, index).join('/')}
                  currentPath={props.path}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
      </ol>
    </nav>
  )
}
