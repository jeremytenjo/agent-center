import { useState } from 'react'
import { ArrowLeftIcon } from 'lucide-react'

import { AgentTypeEditor } from '../../modules/conversations/ui/AgentTypeEditor/AgentTypeEditor'
import { Badge, ErrorState, Section } from '../../components/ui/Ui'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { Skeleton } from '../../components/ui/skeleton'
import type { AgentTypeOrigins } from '../../core/agents/agentTypes/agentTypes'
import { useApiResource } from '../../utils/api/useApiResource/useApiResource'
import { capitalizeName } from '../../utils/lib/formatName/formatName'
import type { AgentModelSettingsView } from '../../schemas/agentModel.schema'
import { FEATURE_AGENT_TYPE_ID, type AgentType } from '../../schemas/agentType.schema'
import { apiPost } from '../../utils/api/api/api'
import {
  agentTypeNote,
  agentTypesHref,
  type AgentTypeScope,
} from '../AgentTypesPage/agentTypeNotes'

type AgentTypeDetail = {
  type: AgentType
  origin: AgentTypeOrigins[string]
  conversations: number
  startDefault?: { modelId: string; effort: string }
  instructions?: string
}

const capitalize = (value: string): string =>
  `${value.charAt(0).toUpperCase()}${value.slice(1)}`

const formatDate = (value: string): string =>
  new Date(value).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })

function AgentTypeSkeleton() {
  return (
    <div className='flex flex-col gap-6' role='status' aria-label='Loading agent type'>
      <div aria-hidden='true' className='flex flex-col gap-2'>
        <div className='flex items-center gap-2'>
          <Skeleton className='h-8 w-48' />
          <Skeleton className='h-5 w-16 rounded-full' />
        </div>
        <Skeleton className='h-4 w-96 max-w-full' />
      </div>
      <Card aria-hidden='true' className='gap-0'>
        <CardHeader className='pb-3'>
          <Skeleton className='h-4 w-20' />
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          <Skeleton className='h-4 w-5/6' />
          <dl className='grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2'>
            {[0, 1, 2, 3, 4, 5].map((item) => (
              <div key={item} className='flex flex-col gap-1.5'>
                <Skeleton className='h-3 w-24' />
                <Skeleton className='h-4 w-36' />
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <Card aria-hidden='true' className='gap-0'>
        <CardHeader className='pb-3'>
          <Skeleton className='h-4 w-28' />
        </CardHeader>
        <CardContent className='flex flex-col gap-3'>
          <Skeleton className='h-3.5 w-3/4' />
          <Skeleton className='h-32 w-full rounded-lg' />
        </CardContent>
      </Card>
    </div>
  )
}

function BackToAgentTypes(props: { scope: AgentTypeScope; onBack?: () => void }) {
  const { scope } = props
  return props.onBack ? (
    <Button
      type='button'
      variant='ghost'
      size='sm'
      className='w-fit px-1.5 text-muted-foreground'
      onClick={props.onBack}
    >
      <ArrowLeftIcon aria-hidden='true' data-icon='inline-start' />
      Agent Types
    </Button>
  ) : (
    <Button
      asChild
      variant='ghost'
      size='sm'
      className='w-fit px-1.5 text-muted-foreground'
    >
      <a href={agentTypesHref({ scope })}>
        <ArrowLeftIcon aria-hidden='true' data-icon='inline-start' />
        Agent Types
      </a>
    </Button>
  )
}

/** The type's name and badges, with Edit and Archive for custom types. */
function AgentTypeHeader(props: {
  type: AgentType
  inherited: boolean
  overrides: boolean
  busy: boolean
  canEdit: boolean
  onEdit: () => void
  onToggleArchive: () => void
}) {
  const { type, inherited, overrides } = props
  return (
    <header className='flex flex-wrap items-start justify-between gap-4'>
      <div className='flex min-w-0 flex-col gap-2'>
        <div className='flex flex-wrap items-center gap-2'>
          <h1 className='text-2xl font-semibold tracking-tight text-balance'>
            {capitalizeName(type.name)}
          </h1>
          {type.builtIn ? <Badge tone='info'>Built-in</Badge> : null}
          {type.archivedAt ? <Badge tone='neutral'>Archived</Badge> : null}
          {inherited ? <Badge tone='info'>Agent Center</Badge> : null}
          {overrides ? <Badge tone='info'>Overrides Agent Center</Badge> : null}
        </div>
        {type.description ? (
          <p className='max-w-2xl text-sm text-pretty text-muted-foreground'>
            {type.description}
          </p>
        ) : null}
      </div>
      {type.builtIn ? null : (
        <div className='flex shrink-0 gap-2'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={props.busy || !props.canEdit}
            onClick={props.onEdit}
          >
            Edit
          </Button>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            disabled={props.busy}
            onClick={props.onToggleArchive}
          >
            {type.archivedAt ? 'Restore' : 'Archive'}
          </Button>
        </div>
      )}
    </header>
  )
}

/** The type's own prompt and, when known, everything a new conversation receives. */
function AgentTypePrompts(props: { type: AgentType; instructions?: string }) {
  const { type } = props
  const featureAgent = type.id === FEATURE_AGENT_TYPE_ID
  return (
    <>
      <Section title='System prompt'>
        <div className='flex flex-col gap-3'>
          <p className='text-xs text-pretty text-muted-foreground'>
            {featureAgent
              ? 'Feature agents run a briefing generated for their feature: its plan version, approvals, decisions, open questions, and what the agent may do. This text describes the type and is not sent as is.'
              : type.builtIn
                ? 'The instructions this type adds. Built-in prompts cannot be edited.'
                : 'The instructions this type adds. Editing them affects new conversations only; existing conversations keep the prompt they started with.'}
          </p>
          <Prompt text={type.systemPrompt} />
        </div>
      </Section>

      {props.instructions ? (
        <Section title='Full instructions'>
          <div className='flex flex-col gap-3'>
            <p className='text-xs text-pretty text-muted-foreground'>
              Everything a new conversation receives: Agent Center’s rules for
              conversations without a feature, this type’s prompt, and the enabled
              capabilities.
            </p>
            <Prompt text={props.instructions} />
          </div>
        </Section>
      ) : null}
    </>
  )
}

/** What the type is for, how it starts, and where it is defined. */
function AgentTypeOverview(props: {
  data: AgentTypeDetail
  modelLabel?: string
  scope: AgentTypeScope
  inherited: boolean
  overrides: boolean
}) {
  const { data, scope, inherited, overrides } = props
  const type = data.type
  const featureAgent = type.id === FEATURE_AGENT_TYPE_ID
  return (
    <Section title='Overview'>
      <div className='flex flex-col gap-4'>
        <p className='text-sm text-pretty text-muted-foreground'>
          {agentTypeNote({ type })}
        </p>
        <dl className='grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2'>
          <Detail label='Default model'>
            {featureAgent
              ? 'Chosen per agent'
              : (props.modelLabel ?? data.startDefault?.modelId ?? type.defaultModelId)}
          </Detail>
          <Detail label='Default effort'>
            {featureAgent
              ? 'Chosen per agent'
              : capitalize(data.startDefault?.effort ?? type.defaultEffort)}
          </Detail>
          <Detail label='Conversations'>
            {featureAgent
              ? 'Feature agents are listed with their features'
              : data.conversations}
          </Detail>
          <Detail label='Defined in'>
            {type.builtIn
              ? 'Agent Center (built-in)'
              : inherited
                ? 'Agent Center settings'
                : overrides
                  ? 'This project, overriding Agent Center settings'
                  : scope === 'global'
                    ? 'Agent Center settings'
                    : 'This project'}
          </Detail>
          <Detail label='Id'>
            <code className='font-mono text-xs'>{type.id}</code>
          </Detail>
          {type.builtIn ? null : (
            <Detail label='Updated'>{formatDate(type.updatedAt)}</Detail>
          )}
        </dl>
      </div>
    </Section>
  )
}

/**
 * One agent type: what it is for, how it starts, its prompt, and the full
 * instructions a new conversation of it receives.
 */
export function AgentTypeDetailPage(props: {
  typeId: string
  scope?: AgentTypeScope
  onBack?: () => void
}) {
  const scope = props.scope ?? 'project'
  const detail = useApiResource<AgentTypeDetail>({
    path: `/api/agent-types/${encodeURIComponent(props.typeId)}`,
    // Agent types are local state no file event reports; the page refreshes after its own edits.
    events: { types: [] },
    pollMs: 20_000,
  })
  const models = useApiResource<AgentModelSettingsView>({
    path: '/api/agent-models',
    events: { types: [] },
    pollMs: 20_000,
  })
  const [editorOpen, setEditorOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const data = detail.data
  const type = data?.type
  const model = models.data?.models.find(
    (candidate) => candidate.id === (data?.startDefault?.modelId ?? type?.defaultModelId),
  )
  const inherited = scope === 'project' && data?.origin.origin === 'global'
  const overrides = scope === 'project' && Boolean(data?.origin.overridesGlobal)

  const toggleArchive = async (): Promise<void> => {
    if (!type) return
    setBusy(true)
    setActionError(null)
    try {
      await apiPost({
        path: `/api/agent-types/${encodeURIComponent(type.id)}/archive`,
        body: { archived: !type.archivedAt },
      })
      detail.refresh()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The action failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={
        scope === 'global'
          ? 'flex w-full flex-col gap-6'
          : 'mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8'
      }
    >
      <BackToAgentTypes scope={scope} onBack={props.onBack} />

      {detail.error ? (
        <ErrorState message={detail.error} onRetry={detail.refresh} />
      ) : !data || !type ? (
        <AgentTypeSkeleton />
      ) : (
        <>
          <AgentTypeHeader
            type={type}
            inherited={inherited}
            overrides={overrides}
            busy={busy}
            canEdit={Boolean(models.data?.models.length)}
            onEdit={() => setEditorOpen(true)}
            onToggleArchive={() => void toggleArchive()}
          />

          {actionError ? (
            <p role='alert' className='text-sm text-destructive'>
              {actionError}
            </p>
          ) : null}

          <AgentTypeOverview
            data={data}
            modelLabel={model?.label}
            scope={scope}
            inherited={inherited}
            overrides={overrides}
          />

          <AgentTypePrompts type={type} instructions={data.instructions} />

          <AgentTypeEditor
            open={editorOpen}
            onOpenChange={setEditorOpen}
            type={type}
            models={models.data?.models ?? []}
            onSaved={detail.refresh}
          />
        </>
      )}
    </div>
  )
}

function Detail(props: { label: string; children: React.ReactNode }) {
  return (
    <div className='flex min-w-0 flex-col gap-0.5'>
      <dt className='text-xs text-muted-foreground'>{props.label}</dt>
      <dd className='truncate'>{props.children}</dd>
    </div>
  )
}

function Prompt(props: { text: string }) {
  return (
    <pre className='max-h-[28rem] overflow-auto rounded-lg border bg-muted/30 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground/90'>
      {props.text}
    </pre>
  )
}
