import { useState } from 'react'
import {
  ArrowLeftIcon,
  PlusIcon,
  RotateCcwIcon,
  ShieldAlertIcon,
  Trash2Icon,
} from 'lucide-react'

import { AgentTypeEditor } from '../../components/AgentTypeEditor/AgentTypeEditor'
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
import { useApiResource } from '../../hooks/useApiResource'
import { useHashRoute } from '../../hooks/useHashRoute'
import { capitalizeName } from '../../lib/formatName'
import type { AgentModelSettingsView } from '../../schemas/agentModel.schema'
import type { AgentType } from '../../schemas/agentType.schema'
import type { AgentTypeOrigins } from '../../core/agents/agentTypes/agentTypes'
import { apiDelete, apiPost } from '../../utils/api'

const effortLabel = (value: string): string =>
  `${value.charAt(0).toUpperCase()}${value.slice(1)}`

/** How each built-in type is started and what it can touch. */
const builtInNotes: Record<string, string> = {
  'feature-agent':
    'Start it from a feature. It works on its own branch with the feature briefing and the Agent Center CLI, and cannot approve plans or merges. Model and effort are chosen per agent.',
  'setup-assistant':
    'Opens the Project setup conversation while a project is being set up, and can be started any time from New Agent. It cannot change feature definitions.',
  task: 'Start it from New Agent. It works in the project with the normal shell and file tools, and cannot change feature definitions.',
  'content-creator':
    'Start it from Explore in Content Studio’s Conversations tab, or from New Agent. It reads the attached conversation and the repository, and cannot change feature definitions.',
  default: 'Starts a conversation with no feature. It cannot change feature definitions.',
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'The action failed.'

/**
 * Agent types for one settings layer. In Agent Center settings (`global`) it
 * edits the types every project inherits; in a project it shows those
 * inherited types next to the project's own, and an edit there saves a
 * project override.
 */
export function AgentTypesPage(props: { scope?: 'global' | 'project' }) {
  const global = props.scope === 'global'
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

      <Alert variant='warning'>
        <ShieldAlertIcon aria-hidden='true' />
        <AlertTitle>
          Custom agent prompts are configuration, not a security boundary
        </AlertTitle>
        <AlertDescription>
          A conversation from a custom type runs at the repository root with the normal
          shell and file tools. The system prompt can guide the agent, but it cannot
          restrict what it reads or writes.
        </AlertDescription>
      </Alert>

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
        <div className='flex flex-col gap-3'>
          <Skeleton className='h-32 w-full' />
          <Skeleton className='h-32 w-full' />
        </div>
      ) : (
        <div className='flex flex-col gap-3'>
          {builtInTypes.map((type) => (
            <Card key={type.id}>
              <CardHeader>
                <div className='flex flex-wrap items-center gap-2'>
                  <CardTitle className='text-base'>{capitalizeName(type.name)}</CardTitle>
                  <Badge tone='info'>Built-in</Badge>
                  {type.requiresFeature ? (
                    <Badge tone='neutral'>Requires a feature</Badge>
                  ) : (
                    <Badge tone='neutral'>No feature needed</Badge>
                  )}
                </div>
                <p className='text-sm text-pretty text-muted-foreground'>
                  {type.description}
                </p>
              </CardHeader>
              <CardContent className='flex flex-col gap-2'>
                <p className='text-xs text-pretty text-muted-foreground'>
                  {builtInNotes[type.id] ?? builtInNotes.default}
                </p>
                <p className='text-xs text-muted-foreground'>
                  This type cannot be edited, archived, or deleted.
                </p>
              </CardContent>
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
                      {capitalizeName(type.name)}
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
                  </div>
                  {type.description ? (
                    <p className='text-sm text-pretty text-muted-foreground'>
                      {type.description}
                    </p>
                  ) : null}
                </CardHeader>
                <CardContent className='flex flex-col gap-3'>
                  <p className='text-xs text-muted-foreground'>
                    {model?.label ?? type.defaultModelId} ·{' '}
                    {effortLabel(type.defaultEffort)} effort
                  </p>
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
