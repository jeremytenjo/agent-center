import { DragDropProvider } from '@dnd-kit/react'
import { useSortable } from '@dnd-kit/react/sortable'
import { arrayMove, move } from '@dnd-kit/helpers'
import { pointerIntersection } from '@dnd-kit/collision'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
} from 'lucide-react'
import { Badge } from '../../../components/ui/Ui'
import { Button } from '../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu'
import { DragHandle } from '@agent-center/components/ui/DragHandle/DragHandle'
import { cn } from 'cn'
import { dragDropSensors } from '@agent-center/utils/lib/dragDropSensors/dragDropSensors'
import type { AgentModelSummary } from '../../../schemas/agentModel.schema'

type ProviderModelsListProps = {
  models: AgentModelSummary[]
  defaultId?: string
  busy: boolean
  canDelete: boolean
  onEdit: (model: AgentModelSummary) => void
  onDelete: (model: AgentModelSummary) => void
  onReorder: (modelIds: string[]) => void
}

function ProviderModelRow(props: {
  model: AgentModelSummary
  index: number
  isDefault: boolean
  movable: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  busy: boolean
  canDelete: boolean
  onEdit: () => void
  onDelete: () => void
  onMoveUp: () => void
  onMoveDown: () => void
}) {
  const { model, isDefault, busy } = props
  const { ref, handleRef, isDropTarget, isDragSource } = useSortable({
    id: model.id,
    index: props.index,
    disabled: !props.movable || busy,
    collisionDetector: pointerIntersection,
  })
  return (
    <li
      ref={ref}
      className={cn(
        'relative flex items-center gap-3 py-3',
        isDropTarget && !isDragSource && 'bg-accent/60',
      )}
    >
      <DragHandle
        label={`Drag to reorder ${model.label}`}
        handleRef={handleRef}
        disabled={!props.movable || busy}
        className={!props.movable ? 'invisible' : undefined}
      />
      <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
        <div className='flex flex-wrap items-center gap-2'>
          <span className='text-sm font-medium text-foreground'>{model.label}</span>
          {isDefault ? <Badge tone='good'>Default</Badge> : null}
        </div>
        {model.description ? (
          <p className='text-xs text-foreground/70'>{model.description}</p>
        ) : null}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            className='shrink-0 text-foreground/70 hover:text-foreground'
            aria-label={`Actions for ${model.label}`}
            disabled={busy}
          >
            <MoreHorizontalIcon className='size-4' />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          <DropdownMenuItem onSelect={props.onEdit}>
            <PencilIcon className='size-3.5' />
            Edit
          </DropdownMenuItem>
          {!isDefault ? (
            <>
              <DropdownMenuItem disabled={!props.canMoveUp} onSelect={props.onMoveUp}>
                <ArrowUpIcon className='size-3.5' />
                Move up
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!props.canMoveDown} onSelect={props.onMoveDown}>
                <ArrowDownIcon className='size-3.5' />
                Move down
              </DropdownMenuItem>
            </>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant='destructive'
            disabled={!props.canDelete}
            onSelect={props.onDelete}
          >
            <Trash2Icon className='size-3.5' />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

export function ProviderModelsList(props: ProviderModelsListProps) {
  const ids = props.models.map((model) => model.id)
  const firstMovableIndex = props.defaultId ? 1 : 0
  const reorder = (next: string[]) => {
    if (
      props.busy ||
      (props.defaultId && next[0] !== props.defaultId) ||
      next.every((id, index) => id === ids[index])
    )
      return
    props.onReorder(next)
  }
  return (
    <DragDropProvider
      sensors={dragDropSensors}
      // React renders the saved order when the provider settings request completes.
      onDragOver={(event) => event.preventDefault()}
      onDragEnd={(event) => reorder(move(ids, event))}
    >
      <ul
        aria-label='Models'
        className='flex flex-col divide-y divide-border/50 rounded-xl bg-secondary/30 px-4'
      >
        {props.models.map((model, index) => (
          <ProviderModelRow
            key={model.id}
            model={model}
            index={index}
            isDefault={model.id === props.defaultId}
            movable={index >= firstMovableIndex && ids.length - firstMovableIndex > 1}
            canMoveUp={index > firstMovableIndex}
            canMoveDown={index < ids.length - 1}
            busy={props.busy}
            canDelete={props.canDelete}
            onEdit={() => props.onEdit(model)}
            onDelete={() => props.onDelete(model)}
            onMoveUp={() => reorder(arrayMove(ids, index, index - 1))}
            onMoveDown={() => reorder(arrayMove(ids, index, index + 1))}
          />
        ))}
      </ul>
    </DragDropProvider>
  )
}
