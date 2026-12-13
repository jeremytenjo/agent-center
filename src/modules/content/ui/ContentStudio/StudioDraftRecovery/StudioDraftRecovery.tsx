import useSWR from 'swr'
import { Button } from '../../../../../components/ui/button'
import { StudioError } from '../StudioControls'
import { generationApi } from '../studioApi'
import type { GenerationTarget } from '../ContentGeneration'
import type { OpenStudioEntry } from '../OpportunityDetail/OpportunityDetail'

export function StudioDraftRecovery(props: {
  active: boolean
  projectId?: string
  onGenerate: (target: GenerationTarget) => void
  onOpen: OpenStudioEntry
}) {
  const { projectId } = props
  const enabled = props.active && Boolean(projectId)
  const pending = useSWR<{ drafts: { id: string; title: string }[] }>(
    enabled ? ['generation-pending', projectId] : null,
    () => generationApi({ body: { operation: 'generation.pending', projectId } }),
    { refreshInterval: 15000 },
  )
  const recovery = useSWR<{
    edits: { id: string; title: string; category: 'posts' | 'changelog' }[]
  }>(enabled ? ['generation-recovery-list', projectId] : null, () =>
    generationApi({ body: { operation: 'recovery.list', projectId } }),
  )
  if (!enabled || !projectId) return null

  return (
    <>
      <StudioError error={pending.error ?? recovery.error} />
      {pending.data?.drafts?.length ? (
        <section className='flex flex-wrap items-center gap-2'>
          <h3 className='text-xs font-medium'>Private drafts</h3>
          {pending.data.drafts.map((draft) => (
            <Button
              key={draft.id}
              size='xs'
              variant='outline'
              onClick={() =>
                props.onGenerate({ projectId, sources: {}, draftId: draft.id })
              }
            >
              {draft.title}
            </Button>
          ))}
        </section>
      ) : null}
      {recovery.data?.edits?.length ? (
        <section className='flex flex-wrap items-center gap-2'>
          <h3 className='text-xs font-medium'>Recover unsaved edits</h3>
          {recovery.data.edits.map((entry) => (
            <Button
              key={entry.id}
              size='xs'
              variant='outline'
              onClick={() =>
                props.onOpen({ projectId, id: entry.id, category: entry.category })
              }
            >
              {entry.title}
            </Button>
          ))}
        </section>
      ) : null}
    </>
  )
}
