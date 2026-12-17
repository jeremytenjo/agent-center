import { useEffect, type ReactNode } from 'react'
import {
  ArrowLeftIcon,
  EllipsisIcon,
  PanelRightIcon,
  SaveIcon,
  SparklesIcon,
  Trash2Icon,
} from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../../components/ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../../../../../components/ui/tooltip'
import { cn } from '../../../../../lib/utils'
import type { ContentReference } from '../studioApi'
import { PostPublishButton } from '../PostPublishButton/PostPublishButton'

const saveShortcut =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
    ? '⌘S'
    : 'Ctrl+S'

/**
 * The post editor's toolbar: a breadcrumb back to the list, the save state,
 * the post's actions, and the inspector toggle.
 */
export function ContentEditorToolbar(props: {
  title: string
  path: string
  active: boolean
  busy: boolean
  dirty: boolean
  canSave: boolean
  inspector: boolean
  onBack: () => void
  onSave: () => void
  onToggleInspector: () => void
  onGenerate?: () => void
  onRemove?: () => void
  canRemove?: boolean
  /** Local project post reference, used to ask the post's agent to publish. */
  publish?: { reference: ContentReference; onError: (error: unknown) => void }
  /** Extra actions, such as opening the post's agent. */
  actions?: ReactNode
}) {
  const { active, canSave, onSave } = props
  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return
      event.preventDefault()
      if (canSave) onSave()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, canSave, onSave])

  const status = props.busy ? 'Working…' : props.dirty ? 'Unsaved changes' : 'Saved'
  return (
    <TooltipProvider delayDuration={250}>
      <div className='flex items-center gap-2 border-b px-3 py-2'>
        <nav aria-label='Breadcrumb' className='flex min-w-0 flex-1 items-center gap-1'>
          <Button
            size='sm'
            variant='ghost'
            aria-label='Back to posts'
            onClick={props.onBack}
            disabled={props.busy}
            className='shrink-0 text-muted-foreground'
          >
            <ArrowLeftIcon />
            Posts
          </Button>
          <span aria-hidden className='text-muted-foreground'>
            /
          </span>
          <span
            title={props.path}
            aria-current='page'
            className='min-w-0 truncate px-1 text-sm font-medium'
          >
            {props.title}
          </span>
        </nav>
        <span
          aria-live='polite'
          className='flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground'
        >
          <span
            aria-hidden
            className={cn(
              'size-1.5 rounded-full',
              props.dirty || props.busy ? 'bg-warning' : 'bg-success',
            )}
          />
          {status}
        </span>
        {props.actions}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size='sm' onClick={onSave} disabled={!canSave}>
              <SaveIcon />
              Save
            </Button>
          </TooltipTrigger>
          <TooltipContent side='bottom'>Save ({saveShortcut})</TooltipContent>
        </Tooltip>
        {props.publish && (
          <PostPublishButton
            reference={props.publish.reference}
            title={props.title}
            path={props.path}
            dirty={props.dirty}
            disabled={props.busy}
            onError={props.publish.onError}
          />
        )}
        {(props.onGenerate || props.onRemove) && (
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button size='icon-sm' variant='ghost' aria-label='More post actions'>
                    <EllipsisIcon />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side='bottom'>More actions</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align='end'>
              {props.onGenerate && (
                <DropdownMenuItem
                  disabled={props.busy || props.dirty}
                  onSelect={props.onGenerate}
                >
                  <SparklesIcon />
                  <span className='flex flex-col'>
                    Generate a new draft from this post
                    {props.dirty && (
                      <span className='text-xs text-muted-foreground'>
                        Save your edits first
                      </span>
                    )}
                  </span>
                </DropdownMenuItem>
              )}
              {props.onGenerate && props.onRemove && <DropdownMenuSeparator />}
              {props.onRemove && (
                <DropdownMenuItem
                  variant='destructive'
                  disabled={props.canRemove === false}
                  onSelect={props.onRemove}
                >
                  <Trash2Icon />
                  Remove post
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size='icon-sm'
              variant='ghost'
              aria-label='Inspector'
              aria-pressed={props.inspector}
              onClick={props.onToggleInspector}
              className={cn(props.inspector && 'bg-muted text-foreground')}
            >
              <PanelRightIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent side='bottom'>
            {props.inspector ? 'Hide inspector' : 'Show inspector'}
          </TooltipContent>
        </Tooltip>
      </div>
    </TooltipProvider>
  )
}
