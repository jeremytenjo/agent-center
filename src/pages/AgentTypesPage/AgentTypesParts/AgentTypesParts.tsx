import { ArrowLeftIcon, PlusIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react'
import { useHashRoute } from '../../../app/routing/useHashRoute/useHashRoute'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../components/ui/alert-dialog'
import { Badge } from '../../../components/ui/Ui'
import { Button } from '../../../components/ui/button'
import {
  Card,
  CardContent,
  CardFooter,
  CardFooterActions,
  CardFooterHint,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import { Skeleton } from '../../../components/ui/skeleton'
import { capitalizeName } from '../../../utils/lib/formatName/formatName'
import type { AgentType } from '../../../schemas/agentType.schema'
import { agentTypeHref, agentTypeNote, type AgentTypeScope } from '../agentTypeNotes'
import type { ReactNode } from 'react'

const effortLabel = (value: string): string =>
  `${value.charAt(0).toUpperCase()}${value.slice(1)}`

/** A type's name, linking to its page. */
export function TypeLink(props: {
  scope: AgentTypeScope
  type: AgentType
  onSelectType?: (typeId: string) => void
}) {
  if (props.onSelectType) {
    return (
      <button
        type='button'
        onClick={() => props.onSelectType?.(props.type.id)}
        className='rounded-sm text-left underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none'
      >
        {capitalizeName(props.type.name)}
      </button>
    )
  }
  return (
    <a
      href={agentTypeHref({ scope: props.scope, id: props.type.id })}
      className='rounded-sm underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none'
    >
      {capitalizeName(props.type.name)}
    </a>
  )
}

function DetailsButton(props: {
  scope: AgentTypeScope
  type: AgentType
  variant: 'outline' | 'ghost'
  onSelectType?: (typeId: string) => void
}) {
  const { scope, type } = props
  return props.onSelectType ? (
    <Button
      type='button'
      variant={props.variant}
      size='sm'
      onClick={() => props.onSelectType?.(type.id)}
    >
      View details
    </Button>
  ) : (
    <Button asChild variant={props.variant} size='sm'>
      <a href={agentTypeHref({ scope, id: type.id })}>View details</a>
    </Button>
  )
}

export function AgentTypesSkeleton() {
  return (
    <div className='flex flex-col gap-3' role='status' aria-label='Loading agent types'>
      {[0, 1, 2].map((item) => (
        <Card key={item} aria-hidden='true'>
          <CardHeader>
            <div className='flex items-center gap-2'>
              <Skeleton className='h-5 w-36' />
              <Skeleton className='h-5 w-16 rounded-full' />
            </div>
            <Skeleton className='h-4 w-3/4' />
          </CardHeader>
          <CardContent className='flex flex-col gap-2'>
            <div className='flex flex-wrap items-center gap-3'>
              <Skeleton className='h-8 w-44 rounded-md' />
              <Skeleton className='h-8 w-28 rounded-md' />
            </div>
            <Skeleton className='h-3.5 w-5/6' />
            <Skeleton className='h-3.5 w-2/3' />
          </CardContent>
          <CardFooter>
            <div className='flex items-center gap-2'>
              <Skeleton className='h-8 w-24 rounded-md' />
              <Skeleton className='h-8 w-16 rounded-md' />
            </div>
          </CardFooter>
        </Card>
      ))}
    </div>
  )
}

export function BuiltInTypeCard(props: {
  scope: AgentTypeScope
  type: AgentType
  overridden: boolean
  modelDefault: ReactNode
  onSelectType?: (typeId: string) => void
}) {
  const { scope, type } = props
  return (
    <Card key={type.id}>
      <CardHeader>
        <div className='flex flex-wrap items-center gap-2'>
          <CardTitle className='text-base'>
            <TypeLink scope={scope} type={type} onSelectType={props.onSelectType} />
          </CardTitle>
          <Badge tone='info'>Built-in</Badge>
          {props.overridden ? <Badge>Overridden</Badge> : null}
        </div>
        <p className='text-sm text-pretty text-muted-foreground'>{type.description}</p>
      </CardHeader>
      <CardContent className='flex flex-col gap-2'>
        {props.modelDefault}
        <p className='text-xs text-pretty text-muted-foreground'>
          {agentTypeNote({ type })}
        </p>
        <p className='text-xs text-muted-foreground'>
          This type cannot be edited, archived, or deleted.
        </p>
      </CardContent>
      <CardFooter>
        <CardFooterActions>
          <DetailsButton
            scope={scope}
            type={type}
            variant='outline'
            onSelectType={props.onSelectType}
          />
        </CardFooterActions>
      </CardFooter>
    </Card>
  )
}

export function CustomTypeCard(props: {
  scope: AgentTypeScope
  type: AgentType
  modelLabel: string
  /** Why this person's new conversations start on another model, if they do. */
  modelNote?: string
  busy: boolean
  inherited: boolean
  overrides: boolean
  overridden: boolean
  modelDefault: ReactNode
  onSelectType?: (typeId: string) => void
  onEdit: () => void
  onToggleArchive: () => void
  onReset: () => void
  onDelete: () => void
}) {
  const { scope, type, busy } = props
  return (
    <Card key={type.id}>
      <CardHeader>
        <div className='flex flex-wrap items-center gap-2'>
          <CardTitle className='text-base'>
            <TypeLink scope={scope} type={type} onSelectType={props.onSelectType} />
          </CardTitle>
          {type.archivedAt ? (
            <Badge tone='neutral'>Archived</Badge>
          ) : (
            <Badge tone='good'>Active</Badge>
          )}
          {props.inherited ? <Badge tone='info'>Agent Center</Badge> : null}
          {props.overrides ? <Badge tone='info'>Overrides Agent Center</Badge> : null}
          {props.overridden ? <Badge>Overridden</Badge> : null}
        </div>
        {type.description ? (
          <p className='text-sm text-pretty text-muted-foreground'>{type.description}</p>
        ) : null}
      </CardHeader>
      <CardContent className='flex flex-col gap-3'>
        {props.modelDefault ?? (
          <p className='text-xs text-muted-foreground'>
            {props.modelLabel} · {effortLabel(type.defaultEffort)} effort
          </p>
        )}
        {props.modelNote ? (
          <p className='text-xs text-pretty text-muted-foreground'>{props.modelNote}</p>
        ) : null}
        <p className='line-clamp-2 font-mono text-xs text-muted-foreground'>
          {type.systemPrompt}
        </p>
      </CardContent>
      <CardFooter>
        {type.archivedAt ? (
          <CardFooterHint>
            Archived types cannot start new conversations; existing conversations keep
            working.
          </CardFooterHint>
        ) : props.inherited ? (
          <CardFooterHint>
            Shared from Agent Center settings. Editing it here saves an override for this
            project.
          </CardFooterHint>
        ) : null}
        <CardFooterActions>
          <DetailsButton
            scope={scope}
            type={type}
            variant='ghost'
            onSelectType={props.onSelectType}
          />
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={props.onEdit}
            disabled={busy}
          >
            Edit
          </Button>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={props.onToggleArchive}
            disabled={busy}
          >
            {type.archivedAt ? 'Restore' : 'Archive'}
          </Button>
          {props.inherited ? null : props.overrides ? (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={props.onReset}
              disabled={busy}
            >
              <RotateCcwIcon aria-hidden='true' data-icon='inline-start' />
              Reset to Agent Center
            </Button>
          ) : (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              className='text-destructive'
              onClick={props.onDelete}
              disabled={busy}
            >
              <Trash2Icon aria-hidden='true' data-icon='inline-start' />
              Delete
            </Button>
          )}
        </CardFooterActions>
      </CardFooter>
    </Card>
  )
}

export function DeleteTypeDialog(props: {
  global: boolean
  target: AgentType | null
  onClose: () => void
  onConfirm: (type: AgentType) => void
}) {
  const { global } = props
  return (
    <AlertDialog
      open={props.target !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {props.target?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {global
              ? 'This removes the type from every project that has not overridden it. A type referenced by a conversation in any project cannot be deleted; archive it instead so existing conversations keep working.'
              : 'This removes the type from the picker. A type referenced by a conversation cannot be deleted; archive it instead so existing conversations keep working.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className='bg-destructive text-white hover:bg-destructive/90'
            onClick={() => {
              if (props.target) props.onConfirm(props.target)
            }}
          >
            Delete type
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function AgentTypesHeader(props: {
  global: boolean
  canCreate: boolean
  onNew: () => void
}) {
  const { global, canCreate } = props
  const { navigate } = useHashRoute()
  return (
    <div className='flex flex-col gap-3'>
      {global ? null : (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          className='w-fit px-1.5 text-muted-foreground'
          onClick={() => navigate({ to: '#/agent-center/settings' })}
        >
          <ArrowLeftIcon aria-hidden='true' data-icon='inline-start' />
          Settings
        </Button>
      )}
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='flex flex-col gap-1'>
          {global ? (
            <h2 className='text-lg font-semibold tracking-tight text-balance'>
              Shared agent types
            </h2>
          ) : (
            <h1 className='text-2xl font-semibold tracking-tight text-balance'>
              Agent types
            </h1>
          )}
          <p className='max-w-2xl text-sm text-pretty text-muted-foreground'>
            {global
              ? 'Reusable prompts with a default model and effort, available in every project. A project can override or archive one in its own settings.'
              : 'Reusable prompts with a default model and effort. Types from Agent Center settings appear here too; editing one saves an override for this project. Create a conversation from a type with New Agent in the Agents sidebar.'}
          </p>
        </div>
        <Button type='button' onClick={props.onNew} disabled={!canCreate}>
          <PlusIcon aria-hidden='true' data-icon='inline-start' />
          New type
        </Button>
      </div>
    </div>
  )
}
