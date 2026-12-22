import { useState } from 'react'
import { ArrowLeftIcon, PlusIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react'

import { AgentTypeEditor } from '@agent-center/modules/conversations/ui/AgentTypeEditor/AgentTypeEditor'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog'
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert'
import { Badge, EmptyState, ErrorState } from '../../components/ui/Ui'
import { Button } from '../../components/ui/button'
import {
  Card,
  CardContent,
  CardFooter,
  CardFooterActions,
  CardFooterHint,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { Skeleton } from '../../components/ui/skeleton'
import { useApiResource } from '@agent-center/utils/api/useApiResource/useApiResource'
import { useHashRoute } from '@agent-center/utils/navigation/useHashRoute/useHashRoute'
import { capitalizeName } from '@agent-center/utils/lib/formatName/formatName'
import type { AgentModelSettingsView } from '../../schemas/agentModel.schema'
import type { AgentType } from '../../schemas/agentType.schema'
import type { AgentTypeOrigins } from '../../core/agents/agentTypes/agentTypes'
import { agentTypeHref, agentTypeNote, type AgentTypeScope } from './agentTypeNotes'
import { AgentTypeModelDefault } from './AgentTypeModelDefault/AgentTypeModelDefault'
import { useProviderSource } from '../AgentSettingsPage/ProviderSourceSettings/ProviderSourceSettings'
import { apiDelete, apiPost } from '@agent-center/utils/api/api/api'

const effortLabel = (value: string): string =>
  `${value.charAt(0).toUpperCase()}${value.slice(1)}`

/** A type's name, linking to its page. */
function TypeLink(props: {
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

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'The action failed.'

/**
 * Agent types for one settings layer. In Agent Center settings (`global`) it
 * edits the types every project inherits; in a project it shows those
 * inherited types next to the project's own, and an edit there saves a
 * project override.
 */
export function AgentTypesPage(props: {
  scope?: 'global' | 'project'
  onSelectType?: (typeId: string) => void
}) {
  const global = props.scope === 'global'
  const scope = props.scope ?? 'project'
  const { navigate } = useHashRoute()
  const typesResource = useApiResource<{
    types: AgentType[]
    origins?: AgentTypeOrigins
  }>({
    path: '/api/agent-types?includeArchived=1',
    // Agent types are local state no file event reports; the page refreshes after its own edits.
    events: { types: [] },
    pollMs: 20_000,
  })
  const modelsResource = useApiResource<AgentModelSettingsView>({
    path: '/api/agent-models',
    // A provider can be connected from another panel.
    events: { types: [] },
    pollMs: 20_000,
  })
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<AgentType | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AgentType | null>(null)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const types = typesResource.data?.types ?? []
  const models = modelsResource.data?.models ?? []
  const builtInTypes = types.filter((type) => type.builtIn)
  const customTypes = types.filter((type) => !type.builtIn)
  const origins = typesResource.data?.origins ?? {}
  const inherited = (type: AgentType): boolean =>
    !global && origins[type.id]?.origin === 'global'
  const overrides = (type: AgentType): boolean =>
    !global && Boolean(origins[type.id]?.overridesGlobal)
  const canCreate = models.length > 0
  const { data: providerSource } = useProviderSource()
  // A project on Agent Center or shared accounts inherits each type default it does not set.
  const overriddenDefault = (type: AgentType): boolean =>
    !global &&
    Boolean(providerSource) &&
    providerSource?.source.type !== 'own' &&
    (providerSource?.overriddenDefaults ?? []).includes(`typeDefaults:${type.id}`)
  // Custom types belong to one project; Agent Center defaults cover the built-in ones.
  const modelDefault = (type: AgentType) =>
    modelsResource.data && !type.archivedAt && (!global || type.builtIn) ? (
      <AgentTypeModelDefault
        type={type}
        settings={modelsResource.data}
        onSaved={modelsResource.refresh}
        onError={setActionError}
      />
    ) : null

  const openNew = (): void => {
    setEditing(null)
    setActionError(null)
    setEditorOpen(true)
  }

  const openEdit = (type: AgentType): void => {
    setEditing(type)
    setActionError(null)
    setEditorOpen(true)
  }

  const toggleArchive = async (type: AgentType): Promise<void> => {
    setPendingId(type.id)
    setActionError(null)
    try {
      await apiPost({
        path: `/api/agent-types/${encodeURIComponent(type.id)}/archive`,
        body: { archived: !type.archivedAt },
      })
      typesResource.refresh()
    } catch (error) {
      setActionError(messageOf(error))
    } finally {
      setPendingId(null)
    }
  }

  const remove = async (type: AgentType): Promise<void> => {
    setPendingId(type.id)
    setActionError(null)
    try {
      await apiDelete({
        path: `/api/agent-types/${encodeURIComponent(type.id)}`,
        body: {},
      })
      setDeleteTarget(null)
      typesResource.refresh()
    } catch (error) {
      setActionError(messageOf(error))
      setDeleteTarget(null)
    } finally {
      setPendingId(null)
    }
  }

  return (
    <div
      className={
        global
          ? 'flex w-full flex-col gap-6'
          : 'mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8'
      }
    >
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
          <Button type='button' onClick={openNew} disabled={!canCreate}>
            <PlusIcon aria-hidden='true' data-icon='inline-start' />
            New type
          </Button>
        </div>
      </div>

      {!canCreate && !modelsResource.loading ? (
        <Alert>
          <AlertTitle>No enabled models</AlertTitle>
          <AlertDescription>
            Configure at least one enabled model in Agent Center settings before creating
            an agent type.
          </AlertDescription>
        </Alert>
      ) : null}

      {actionError ? (
        <p role='alert' className='text-sm text-destructive'>
          {actionError}
        </p>
      ) : null}

      {typesResource.error ? (
        <ErrorState message={typesResource.error} onRetry={typesResource.refresh} />
      ) : typesResource.loading && !typesResource.data ? (
        <div
          className='flex flex-col gap-3'
          role='status'
          aria-label='Loading agent types'
        >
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
      ) : (
        <div className='flex flex-col gap-3'>
          {builtInTypes.map((type) => (
            <Card key={type.id}>
              <CardHeader>
                <div className='flex flex-wrap items-center gap-2'>
                  <CardTitle className='text-base'>
                    <TypeLink
                      scope={scope}
                      type={type}
                      onSelectType={props.onSelectType}
                    />
                  </CardTitle>
                  <Badge tone='info'>Built-in</Badge>
                  {overriddenDefault(type) ? <Badge>Overridden</Badge> : null}
                </div>
                <p className='text-sm text-pretty text-muted-foreground'>
                  {type.description}
                </p>
              </CardHeader>
              <CardContent className='flex flex-col gap-2'>
                {modelDefault(type)}
                <p className='text-xs text-pretty text-muted-foreground'>
                  {agentTypeNote({ type })}
                </p>
                <p className='text-xs text-muted-foreground'>
                  This type cannot be edited, archived, or deleted.
                </p>
              </CardContent>
              <CardFooter>
                <CardFooterActions>
                  {props.onSelectType ? (
                    <Button
                      type='button'
                      variant='outline'
                      size='sm'
                      onClick={() => props.onSelectType?.(type.id)}
                    >
                      View details
                    </Button>
                  ) : (
                    <Button asChild variant='outline' size='sm'>
                      <a href={agentTypeHref({ scope, id: type.id })}>View details</a>
                    </Button>
                  )}
                </CardFooterActions>
              </CardFooter>
            </Card>
          ))}

          {customTypes.map((type) => {
            const model = models.find((candidate) => candidate.id === type.defaultModelId)
            const busy = pendingId === type.id
            return (
              <Card key={type.id}>
                <CardHeader>
                  <div className='flex flex-wrap items-center gap-2'>
                    <CardTitle className='text-base'>
                      <TypeLink
                        scope={scope}
                        type={type}
                        onSelectType={props.onSelectType}
                      />
                    </CardTitle>
                    {type.archivedAt ? (
                      <Badge tone='neutral'>Archived</Badge>
                    ) : (
                      <Badge tone='good'>Active</Badge>
                    )}
                    {inherited(type) ? <Badge tone='info'>Agent Center</Badge> : null}
                    {overrides(type) ? (
                      <Badge tone='info'>Overrides Agent Center</Badge>
                    ) : null}
                    {overriddenDefault(type) ? <Badge>Overridden</Badge> : null}
                  </div>
                  {type.description ? (
                    <p className='text-sm text-pretty text-muted-foreground'>
                      {type.description}
                    </p>
                  ) : null}
                </CardHeader>
                <CardContent className='flex flex-col gap-3'>
                  {modelDefault(type) ?? (
                    <p className='text-xs text-muted-foreground'>
                      {model?.label ?? type.defaultModelId} ·{' '}
                      {effortLabel(type.defaultEffort)} effort
                    </p>
                  )}
                  <p className='line-clamp-2 font-mono text-xs text-muted-foreground'>
                    {type.systemPrompt}
                  </p>
                </CardContent>
                <CardFooter>
                  {type.archivedAt ? (
                    <CardFooterHint>
                      Archived types cannot start new conversations; existing
                      conversations keep working.
                    </CardFooterHint>
                  ) : inherited(type) ? (
                    <CardFooterHint>
                      Shared from Agent Center settings. Editing it here saves an override
                      for this project.
                    </CardFooterHint>
                  ) : null}
                  <CardFooterActions>
                    {props.onSelectType ? (
                      <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        onClick={() => props.onSelectType?.(type.id)}
                      >
                        View details
                      </Button>
                    ) : (
                      <Button asChild variant='ghost' size='sm'>
                        <a href={agentTypeHref({ scope, id: type.id })}>View details</a>
                      </Button>
                    )}
                    <Button
                      type='button'
                      variant='outline'
                      size='sm'
                      onClick={() => openEdit(type)}
                      disabled={busy}
                    >
                      Edit
                    </Button>
                    <Button
                      type='button'
                      variant='ghost'
                      size='sm'
                      onClick={() => void toggleArchive(type)}
                      disabled={busy}
                    >
                      {type.archivedAt ? 'Restore' : 'Archive'}
                    </Button>
                    {inherited(type) ? null : overrides(type) ? (
                      <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        onClick={() => void remove(type)}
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
                        onClick={() => setDeleteTarget(type)}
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
          })}

          {customTypes.length === 0 ? (
            <EmptyState
              title='No custom agent types yet'
              body='Create a type with its own prompt, default model, and effort, then start a conversation from it in the sidebar.'
              action={
                <Button type='button' size='sm' onClick={openNew} disabled={!canCreate}>
                  <PlusIcon aria-hidden='true' data-icon='inline-start' />
                  New type
                </Button>
              }
            />
          ) : null}
        </div>
      )}

      <AgentTypeEditor
        open={editorOpen}
        onOpenChange={setEditorOpen}
        type={editing}
        models={models}
        onSaved={typesResource.refresh}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.name}?</AlertDialogTitle>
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
                if (deleteTarget) void remove(deleteTarget)
              }}
            >
              Delete type
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
