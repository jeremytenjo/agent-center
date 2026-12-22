import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '../../../../components/ui/button'
import { Badge } from '../../../../components/ui/badge'
import { WaypointsIcon } from 'lucide-react'
import { Skeleton } from '../../../../components/ui/skeleton'
import { EmptyState } from '../../../../components/ui/Ui'
import { Textarea } from '../../../../components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { openAgentRail } from '@agent-center/modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { writeAgentConversationParam } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { KnowledgeRecords } from './ContentEvidenceInspector'
import {
  StudioConfirm,
  StudioError,
  StudioSection,
  StudioText,
  type StudioConfirmation,
} from './StudioControls'
import { knowledgeApi, type StudioContextDetail, type StudioProject } from './studioApi'

type ContextRow = {
  id: string
  title: string
  featureId?: string
  projectId: string
  projectName: string
}
type Snapshot = {
  markdown?: string
  digest: string
  path: string
  referencesDeletedSource?: boolean
}
const relationGroups = [
  ['sessions', 'Development sessions and agents'],
  ['ambiguousGit', 'Inferred Git associations'],
  ['gitCoverage', 'Git coverage'],
  ['ownershipHistory', 'Ownership history'],
  ['modelRuns', 'Model runs'],
] as const

export function DevelopmentContext(props: {
  active: boolean
  projectId?: string
  currentProjectId?: string
  projects: StudioProject[]
  featureId?: string
  conversationId?: string
  onGenerate?: (context: ContextRow) => void
}) {
  const [selected, setSelected] = useState<ContextRow>()
  const [confirmation, setConfirmation] = useState<StudioConfirmation | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [form, setForm] = useState({
    featureId: '',
    conversationId: '',
    conversationFeature: '',
    revision: '',
  })
  const [snapshot, setSnapshot] = useState<{
    data: Snapshot
    mode: 'preview' | 'snapshot'
    target: ContextRow
  }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [status, setStatus] = useState('')
  const list = useSWR<{
    contexts: ContextRow[]
    truncated: boolean
    diagnostics: { message: string }[]
  }>(
    props.active
      ? ['studio-knowledge', props.projectId, props.featureId, props.conversationId]
      : null,
    () =>
      knowledgeApi({
        body: {
          operation: 'list',
          projectId: props.projectId,
          featureId: props.featureId,
          conversationId: props.conversationId,
        },
      }),
  )
  const detail = useSWR<StudioContextDetail>(
    props.active && selected
      ? ['studio-knowledge', selected.projectId, selected.id]
      : null,
    () =>
      knowledgeApi({
        body: {
          operation: 'show',
          projectId: selected?.projectId,
          contextId: selected?.id,
        },
      }),
  )
  const context = detail.data
  const targetProject = props.projectId ?? props.currentProjectId
  const run = async (operation: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError(undefined)
    setStatus('')
    try {
      await operation()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  const send = <T,>(body: Record<string, unknown>, target = selected) =>
    knowledgeApi<T>({
      body: { ...body, contextId: target?.id, projectId: target?.projectId },
    })
  const refresh = async (body: Record<string, unknown>) => {
    await send(body)
    await Promise.all([list.mutate(), detail.mutate()])
    setStatus('Development context updated.')
  }
  const create = () =>
    void run(async () => {
      const result = await knowledgeApi<{
        context: Omit<ContextRow, 'projectName' | 'projectId'>
      }>({
        body: {
          operation: 'create',
          projectId: targetProject,
          title: title.trim() || undefined,
          featureId: props.featureId,
        },
      })
      if (targetProject)
        setSelected({
          ...result.context,
          projectId: targetProject,
          projectName:
            props.projects.find((item) => item.projectId === targetProject)?.name ??
            targetProject,
        })
      setCreateOpen(false)
      setTitle('')
      if (props.conversationId) {
        try {
          await knowledgeApi({
            body: {
              operation: 'link-conversation',
              projectId: targetProject,
              contextId: result.context.id,
              conversationId: props.conversationId,
            },
          })
        } catch (failure) {
          const reason = failure instanceof Error ? failure.message : String(failure)
          throw new Error(
            'Context created. Link the conversation from Manage associations to retry. ' +
              reason,
          )
        }
      }
      await list.mutate()
    })
  const preview = (mode: 'preview' | 'snapshot') => {
    if (!selected) return
    const target = selected
    void run(async () => {
      const data = await send<Snapshot>(
        {
          operation: mode,
          ...(mode === 'snapshot' ? { featureId: target.featureId || undefined } : {}),
        },
        target,
      )
      setSnapshot({ data, mode, target })
    })
  }
  return (
    <div className='flex flex-col gap-3 p-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h2 className='font-medium'>Development Context</h2>
        <div className='flex gap-2'>
          <Button
            size='sm'
            variant='outline'
            onClick={() => {
              void list.mutate()
              void detail.mutate()
            }}
          >
            Refresh list
          </Button>
          <Button
            size='sm'
            disabled={!targetProject || busy}
            onClick={() => setCreateOpen(true)}
          >
            New context
          </Button>
        </div>
      </div>
      {!targetProject && (
        <p className='text-xs text-muted-foreground'>
          Select a project to create a development context.
        </p>
      )}
      <StudioError error={list.error ?? detail.error ?? error} />
      {status && (
        <p role='status' className='text-muted-foreground'>
          {status}
        </p>
      )}
      {list.data && !list.data.contexts.length && !selected && (
        <EmptyState
          icon={<WaypointsIcon />}
          title='No development contexts'
          body='Create a context to collect feature, conversation or Git evidence.'
        />
      )}
      <div className='grid gap-3 @2xl:grid-cols-[minmax(12rem,1fr)_minmax(0,2fr)]'>
        <div className='flex flex-col gap-1'>
          {list.isLoading && (
            <div
              className='flex flex-col gap-1'
              aria-label='Loading development contexts'
            >
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className='flex flex-col gap-1.5 px-2 py-2'>
                  <Skeleton className='h-4 w-3/4' />
                  <Skeleton className='h-3 w-1/2' />
                </div>
              ))}
            </div>
          )}
          {list.data?.contexts.map((item) => (
            <Button
              key={item.projectId + item.id}
              variant={
                selected?.id === item.id && selected.projectId === item.projectId
                  ? 'secondary'
                  : 'ghost'
              }
              className='h-auto min-w-0 justify-start px-2 py-2 text-left whitespace-normal'
              onClick={() => {
                setSelected(item)
                setError(undefined)
                setStatus('')
                setForm({
                  featureId: '',
                  conversationId: props.conversationId ?? '',
                  conversationFeature: '',
                  revision: '',
                })
              }}
            >
              <span className='min-w-0 break-words'>
                {item.title}
                <span className='block text-xs text-muted-foreground'>
                  {item.featureId ?? 'Standalone'} · {item.id}
                </span>
              </span>
            </Button>
          ))}
          {list.data?.truncated && (
            <p className='text-xs text-muted-foreground'>
              Showing up to 100 contexts per project. Narrow the scope to inspect a
              specific feature or conversation.
            </p>
          )}
          {list.data?.diagnostics.map((item, index) => (
            <p key={index} className='text-xs text-muted-foreground'>
              {item.message}
            </p>
          ))}
        </div>
        {selected && (
          <div className='flex min-w-0 flex-col gap-3 border-l pl-3'>
            <div>
              <h3 className='font-medium'>{selected.title}</h3>
              <p className='text-xs text-muted-foreground'>
                {selected.projectName} · {context?.context.featureId ?? 'Standalone'} ·{' '}
                <code>{selected.id}</code>
              </p>
            </div>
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
                <Button
                  size='xs'
                  variant='outline'
                  onClick={() => props.onGenerate?.(selected)}
                >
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
                  {operation === 'extract'
                    ? 'Extract knowledge'
                    : 'Consolidate knowledge'}
                </Button>
              ))}
            </div>
            {detail.isLoading && (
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
            )}
            {context && (
              <>
                <StudioSection
                  title={'Knowledge records · ' + context.records.length}
                  open
                >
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
                </StudioSection>
                {relationGroups.map(([key, label]) => (
                  <StudioSection key={key} title={label + ' · ' + context[key].length}>
                    {context[key].map((row, index) => (
                      <div
                        key={index}
                        className='flex flex-col gap-1 border-b pb-2 text-xs'
                      >
                        {Object.entries(row)
                          .filter(([, value]) => value != null)
                          .map(([field, value]) => (
                            <div key={field} className='break-all'>
                              <span className='text-muted-foreground'>{field} </span>
                              {typeof value === 'object'
                                ? JSON.stringify(value)
                                : String(value)}
                            </div>
                          ))}
                      </div>
                    ))}
                  </StudioSection>
                ))}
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
                <StudioSection title='Manage associations'>
                  <StudioText
                    label='Conversation ID'
                    value={form.conversationId}
                    onChange={(conversationId) => setForm({ ...form, conversationId })}
                  />
                  <StudioText
                    label='Conversation feature ID (optional)'
                    value={form.conversationFeature}
                    onChange={(conversationFeature) =>
                      setForm({ ...form, conversationFeature })
                    }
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
              </>
            )}
          </div>
        )}
      </div>
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!busy) setCreateOpen(open)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New development context</DialogTitle>
            <DialogDescription>
              {props.featureId ?? 'Project-owned context'}
            </DialogDescription>
          </DialogHeader>
          <form
            className='flex flex-col gap-3'
            onSubmit={(event) => {
              event.preventDefault()
              create()
            }}
          >
            <StudioText label='Context title' value={title} onChange={setTitle} />
            <StudioError error={error} />
            <DialogFooter>
              <Button type='submit' disabled={busy || !targetProject}>
                Create context
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(snapshot)}
        onOpenChange={(open) => {
          if (!open && !busy) setSnapshot(undefined)
        }}
      >
        <DialogContent className='sm:max-w-3xl'>
          <DialogHeader>
            <DialogTitle>
              {snapshot?.mode === 'preview'
                ? 'Review snapshot Markdown'
                : 'Repository snapshot'}
            </DialogTitle>
            <DialogDescription>{snapshot?.data.path}</DialogDescription>
          </DialogHeader>
          {snapshot?.data.referencesDeletedSource ? (
            <StudioError error='This snapshot references a permanently deleted conversation. Review the tracked file and Git history to remove retained copies.' />
          ) : (
            <Textarea
              className='min-h-72 font-mono'
              aria-label='Exact snapshot Markdown'
              readOnly
              value={snapshot?.data.markdown ?? ''}
            />
          )}
          <StudioError error={error} />
          {snapshot?.mode === 'preview' && (
            <DialogFooter>
              <Button
                disabled={busy || !snapshot.data.digest}
                onClick={() =>
                  void run(async () => {
                    await send(
                      { operation: 'persist', approvedDigest: snapshot.data.digest },
                      snapshot.target,
                    )
                    setSnapshot(undefined)
                    await detail.mutate()
                    setStatus('Reviewed snapshot persisted.')
                  })
                }
              >
                Persist reviewed snapshot
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
      <StudioConfirm confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  )
}
