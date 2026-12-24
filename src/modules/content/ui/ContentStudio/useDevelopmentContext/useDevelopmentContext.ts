import type { DevelopmentContextProps } from '../DevelopmentContext'
import { useState } from 'react'
import useSWR from 'swr'
import { type StudioConfirmation } from '../StudioControls'
import { knowledgeApi, type StudioContextDetail } from '../studioApi'

export type ContextRow = {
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

/** The listed development contexts and the selected one's detail. */
function useContextQueries(props: DevelopmentContextProps & { selected?: ContextRow }) {
  const { selected } = props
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
  return { list, detail }
}

export function useDevelopmentContext(props: DevelopmentContextProps) {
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
  const { list, detail } = useContextQueries({ ...props, selected })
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
  const send = <T>(body: Record<string, unknown>, target = selected) =>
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
  return {
    selected,
    setSelected,
    confirmation,
    setConfirmation,
    createOpen,
    setCreateOpen,
    title,
    setTitle,
    form,
    setForm,
    snapshot,
    setSnapshot,
    busy,
    setBusy,
    error,
    setError,
    status,
    setStatus,
    list,
    detail,
    context,
    targetProject,
    run,
    send,
    refresh,
    create,
    preview,
  }
}

export type DevelopmentContextState = ReturnType<typeof useDevelopmentContext>
