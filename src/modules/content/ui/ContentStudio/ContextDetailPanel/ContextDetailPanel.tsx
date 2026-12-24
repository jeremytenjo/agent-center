import type { DevelopmentContextProps } from '../DevelopmentContext'
import { Button } from '../../../../../components/ui/button'
import { Badge } from '../../../../../components/ui/badge'
import { Skeleton } from '../../../../../components/ui/skeleton'
import { openAgentRail } from '../../../../conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { writeAgentConversationParam } from '../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { KnowledgeRecords } from '../ContentEvidenceInspector'
import { StudioSection, StudioText } from '../StudioControls'
import type {
  ContextRow,
  DevelopmentContextState,
} from '../useDevelopmentContext/useDevelopmentContext'

const relationGroups = [
  ['sessions', 'Development sessions and agents'],
  ['ambiguousGit', 'Inferred Git associations'],
  ['gitCoverage', 'Git coverage'],
  ['ownershipHistory', 'Ownership history'],
  ['modelRuns', 'Model runs'],
] as const

/** The selected development context: its sources, snapshot and actions. */
export function ContextDetailPanel(props: {
  contextState: DevelopmentContextState
  selected: ContextRow
  onGenerate?: DevelopmentContextProps['onGenerate']
  currentProjectId?: string
}) {
  const { busy, detail, context, preview } = props.contextState
  const { selected } = props
  return (
    <div className='flex min-w-0 flex-col gap-3 border-l pl-3'>
      <div>
        <h3 className='font-medium'>{selected.title}</h3>
        <p className='text-xs text-muted-foreground'>
          {selected.projectName} · {context?.context.featureId ?? 'Standalone'} ·{' '}
          <code>{selected.id}</code>
        </p>
      </div>
      <ContextActions
        contextState={props.contextState}
        selected={selected}
        onGenerate={props.onGenerate}
      />
      {detail.isLoading && <ContextDetailSkeleton />}
      {context && (
        <>
          <StudioSection title={'Knowledge records · ' + context.records.length} open>
            <KnowledgeRecords records={context.records} />
            {!context.records.length && (
              <p className='text-muted-foreground'>
                Refresh evidence to project the associated feature and Git records.
              </p>
            )}
            {context.truncated && (
              <p className='text-xs text-muted-foreground'>
                The record list reached its display limit.
              </p>
            )}
          </StudioSection>
          <StudioSection title='Conversations'>
            <ContextConversations
              context={context}
              selected={selected}
              currentProjectId={props.currentProjectId}
            />
          </StudioSection>
          <ContextRelations context={context} />
          <StudioSection title='Repository snapshots'>
            {context.snapshots.map((item) => (
              <p key={String(item.path)} className='break-all text-xs'>
                {String(item.path)} · {String(item.indexedAt)}
              </p>
            ))}
            <Button
              size='sm'
              variant='outline'
              onClick={() => preview('snapshot')}
              disabled={busy}
            >
              Open persisted snapshot
            </Button>
          </StudioSection>
          <ManageAssociations contextState={props.contextState} selected={selected} />
        </>
      )}
    </div>
  )
}

type LoadedContext = NonNullable<DevelopmentContextState['context']>

function ContextActions(props: {
  contextState: DevelopmentContextState
  selected: ContextRow
  onGenerate?: DevelopmentContextProps['onGenerate']
}) {
  const { setConfirmation, busy, run, refresh, preview } = props.contextState
  const { selected } = props
  return (
    <div className='flex flex-wrap gap-2'>
      <Button
        size='sm'
        variant='outline'
        disabled={busy}
        onClick={() => void run(() => refresh({ operation: 'refresh' }))}
      >
        Refresh evidence
      </Button>
      <Button
        size='sm'
        variant='outline'
        disabled={busy}
        onClick={() => preview('preview')}
      >
        Preview snapshot
      </Button>
      {props.onGenerate && (
        <Button size='xs' variant='outline' onClick={() => props.onGenerate?.(selected)}>
          Generate draft
        </Button>
      )}
      {(['extract', 'consolidate'] as const).map((operation) => (
        <Button
          key={operation}
          size='sm'
          variant='outline'
          disabled={busy}
          onClick={() =>
            setConfirmation({
              title:
                operation === 'extract'
                  ? 'Extract knowledge with a model?'
                  : 'Consolidate knowledge with a model?',
              message:
                'Agent Center will send a bounded selection of private development evidence to your configured model provider for this operation.',
              action: 'Authorize model use',
              confirm: () =>
                void run(() => refresh({ operation, authorizeModelUse: true })),
            })
          }
        >
          {operation === 'extract' ? 'Extract knowledge' : 'Consolidate knowledge'}
        </Button>
      ))}
    </div>
  )
}

function ContextDetailSkeleton() {
  return (
    <div className='flex flex-col gap-3' aria-label='Loading context details'>
      <div className='flex flex-col gap-2'>
        <Skeleton className='h-4 w-40' />
        <Skeleton className='h-3.5 w-full' />
        <Skeleton className='h-3.5 w-5/6' />
      </div>
      {[0, 1, 2, 3].map((item) => (
        <div key={item} className='border-t pt-2.5'>
          <Skeleton className='h-4 w-36' />
        </div>
      ))}
    </div>
  )
}

function ContextConversations(props: {
  context: LoadedContext
  selected: ContextRow
  currentProjectId?: string
}) {
  const { context, selected } = props
  return (
    <>
      {context.conversations.map((item) => (
        <div
          key={(item.featureId ?? '') + item.conversationId}
          className='flex flex-wrap gap-1'
        >
          {selected.projectId === props.currentProjectId &&
          !item.featureId &&
          !item.completeness.deleted ? (
            <Button
              size='xs'
              variant='link'
              onClick={() => {
                writeAgentConversationParam({
                  conversationId: item.conversationId,
                })
                openAgentRail()
              }}
            >
              {item.conversationId}
            </Button>
          ) : (
            <code>{item.conversationId}</code>
          )}
          <Badge variant='outline'>
            {item.completeness.deleted
              ? 'Permanently deleted'
              : item.completeness.sourceStatus}
          </Badge>
        </div>
      ))}
    </>
  )
}

function ContextRelations(props: { context: LoadedContext }) {
  const { context } = props
  return (
    <>
      {relationGroups.map(([key, label]) => (
        <StudioSection key={key} title={label + ' · ' + context[key].length}>
          {context[key].map((row, index) => (
            <div key={index} className='flex flex-col gap-1 border-b pb-2 text-xs'>
              {Object.entries(row)
                .filter(([, value]) => value != null)
                .map(([field, value]) => (
                  <div key={field} className='break-all'>
                    <span className='text-muted-foreground'>{field} </span>
                    {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                  </div>
                ))}
            </div>
          ))}
        </StudioSection>
      ))}
    </>
  )
}

/** Link conversations and revisions to the context, or change its owner. */
function ManageAssociations(props: {
  contextState: DevelopmentContextState
  selected: ContextRow
}) {
  const { setSelected, setConfirmation, form, setForm, busy, list, run, send, refresh } =
    props.contextState
  const { selected } = props
  return (
    <StudioSection title='Manage associations'>
      <StudioText
        label='Conversation ID'
        value={form.conversationId}
        onChange={(conversationId) => setForm({ ...form, conversationId })}
      />
      <StudioText
        label='Conversation feature ID (optional)'
        value={form.conversationFeature}
        onChange={(conversationFeature) => setForm({ ...form, conversationFeature })}
      />
      <Button
        size='sm'
        variant='outline'
        disabled={busy || !form.conversationId.trim()}
        onClick={() =>
          void run(() =>
            refresh({
              operation: 'link-conversation',
              conversationId: form.conversationId.trim(),
              featureId: form.conversationFeature.trim() || undefined,
            }),
          )
        }
      >
        Link conversation
      </Button>
      <StudioText
        label='Full Git revision'
        value={form.revision}
        onChange={(revision) => setForm({ ...form, revision })}
      />
      <Button
        size='sm'
        variant='outline'
        disabled={busy || !form.revision.trim()}
        onClick={() =>
          void run(() =>
            refresh({
              operation: 'link-revision',
              revision: form.revision.trim(),
            }),
          )
        }
      >
        Link revision
      </Button>
      <StudioText
        label='Owning feature ID'
        value={form.featureId}
        onChange={(featureId) => setForm({ ...form, featureId })}
        placeholder='Leave blank for standalone'
      />
      <Button
        size='sm'
        variant='outline'
        disabled={busy}
        onClick={() =>
          setConfirmation({
            title: 'Change context ownership?',
            message:
              'Set the context owner to ' +
              (form.featureId.trim() || 'the project') +
              '.',
            action: 'Change owner',
            confirm: () =>
              void run(async () => {
                const next = await send<{
                  context: Omit<ContextRow, 'projectId' | 'projectName'>
                }>({
                  operation: 'associate',
                  featureId: form.featureId.trim() || null,
                })
                setSelected({ ...selected, ...next.context })
                await list.mutate()
              }),
          })
        }
      >
        Change context owner
      </Button>
    </StudioSection>
  )
}
