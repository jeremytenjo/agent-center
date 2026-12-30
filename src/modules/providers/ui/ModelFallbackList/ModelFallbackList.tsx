import { useId } from 'react'
import { DragDropProvider } from '@dnd-kit/react'
import { useSortable } from '@dnd-kit/react/sortable'
import { move } from '@dnd-kit/helpers'
import { pointerIntersection } from '@dnd-kit/collision'
import { PlusIcon, XIcon } from 'lucide-react'
import { cn } from 'cn'
import { Badge } from '../../../../components/ui/Ui'
import { Button } from '../../../../components/ui/button'
import { DragHandle } from '../../../../components/ui/DragHandle/DragHandle'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../components/ui/select'
import { dragDropSensors } from '../../../../utils/lib/dragDropSensors/dragDropSensors'
import type {
  AgentModelSummary,
  AgentModelTypeDefault,
} from '../../../../schemas/agentModel.schema'

export type ModelFallback = AgentModelTypeDefault

const effortsOf = (model: AgentModelSummary | undefined) =>
  model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']

const effortName = (effort: string) => effort.charAt(0).toUpperCase() + effort.slice(1)

function FallbackRow(props: {
  entry: ModelFallback
  index: number
  model: AgentModelSummary | undefined
  choices: AgentModelSummary[]
  disabled: boolean
  sortable: boolean
  onChange: (entry: ModelFallback) => void
  onRemove: () => void
}) {
  const { entry, model } = props
  const label = model?.label ?? entry.modelId
  const { ref, handleRef, isDropTarget, isDragSource } = useSortable({
    id: entry.modelId,
    index: props.index,
    disabled: !props.sortable || props.disabled,
    collisionDetector: pointerIntersection,
  })
  return (
    <li
      ref={ref}
      className={cn(
        'flex flex-wrap items-center gap-2 rounded-md py-1',
        isDropTarget && !isDragSource && 'bg-accent/60',
      )}
    >
      <DragHandle
        label={`Drag to reorder ${label}`}
        handleRef={handleRef}
        disabled={!props.sortable || props.disabled}
      />
      <span className='w-4 text-xs text-muted-foreground tabular-nums'>
        {props.index + 1}
      </span>
      <Select
        value={entry.modelId}
        disabled={props.disabled}
        onValueChange={(modelId) => {
          const next = props.choices.find((candidate) => candidate.id === modelId)
          const efforts = effortsOf(next)
          props.onChange({
            modelId,
            effort: efforts.includes(entry.effort)
              ? entry.effort
              : (next?.defaultEffort ?? efforts[0]),
          })
        }}
      >
        <SelectTrigger
          size='sm'
          className='w-56 bg-background/60'
          aria-label={`Fallback ${props.index + 1} model`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {props.choices.map((candidate) => (
            <SelectItem key={candidate.id} value={candidate.id}>
              {candidate.label}
              <span className='ml-auto text-xs text-foreground/65'>
                {candidate.providerName}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={entry.effort}
        disabled={props.disabled}
        onValueChange={(effort) => props.onChange({ ...entry, effort })}
      >
        <SelectTrigger
          size='sm'
          className='w-32 bg-background/60'
          aria-label={`Fallback ${props.index + 1} effort`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {effortsOf(model).map((effort) => (
            <SelectItem key={effort} value={effort}>
              {effortName(effort)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {model && !model.ready ? <Badge tone='warn'>Needs setup</Badge> : null}
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        aria-label={`Remove ${label}`}
        disabled={props.disabled}
        onClick={props.onRemove}
      >
        <XIcon aria-hidden='true' />
      </Button>
    </li>
  )
}

/**
 * An ordered list of fallback models, each with its effort. Drag a row to
 * change the order. The primary model and models already listed are not
 * offered again. Every change reports the whole new list.
 */
export function ModelFallbackList(props: {
  label: string
  description?: string
  /** Enabled models the list may use. */
  models: AgentModelSummary[]
  /** The model the list falls back from; it is never offered. */
  primaryModelId: string
  value: ModelFallback[]
  disabled?: boolean
  onChange: (next: ModelFallback[]) => void
}) {
  const id = useId()
  const disabled = props.disabled ?? false
  const ids = props.value.map((entry) => entry.modelId)
  const unused = props.models.filter(
    (model) => model.id !== props.primaryModelId && !ids.includes(model.id),
  )
  const replace = (index: number, entry: ModelFallback) =>
    props.onChange(props.value.map((item, at) => (at === index ? entry : item)))
  const add = () => {
    const model = unused[0]
    if (!model) return
    props.onChange([
      ...props.value,
      { modelId: model.id, effort: model.defaultEffort ?? effortsOf(model)[0] },
    ])
  }
  return (
    <div className='flex flex-col gap-1.5'>
      <span id={`${id}-label`} className='text-xs text-foreground/70'>
        {props.label}
      </span>
      {props.description ? (
        <p className='text-xs text-pretty text-muted-foreground'>{props.description}</p>
      ) : null}
      {props.value.length ? (
        <DragDropProvider
          sensors={dragDropSensors}
          // The saved order renders once the parent stores the new list.
          onDragOver={(event) => event.preventDefault()}
          onDragEnd={(event) => {
            const next = move(ids, event)
            if (disabled || next.every((modelId, index) => modelId === ids[index])) return
            props.onChange(
              next.map((modelId) =>
                props.value.find((entry) => entry.modelId === modelId)!,
              ),
            )
          }}
        >
          <ol aria-labelledby={`${id}-label`} className='flex flex-col gap-1'>
            {props.value.map((entry, index) => {
              const model = props.models.find(
                (candidate) => candidate.id === entry.modelId,
              )
              return (
                <FallbackRow
                  key={entry.modelId}
                  entry={entry}
                  index={index}
                  model={model}
                  choices={[...(model ? [model] : []), ...unused]}
                  disabled={disabled}
                  sortable={props.value.length > 1}
                  onChange={(next) => replace(index, next)}
                  onRemove={() =>
                    props.onChange(props.value.filter((_, at) => at !== index))
                  }
                />
              )
            })}
          </ol>
        </DragDropProvider>
      ) : null}
      <div>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={disabled || !unused.length}
          onClick={add}
        >
          <PlusIcon aria-hidden='true' />
          Add fallback model
        </Button>
      </div>
    </div>
  )
}
