import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '../../../../components/ui/button'
import type { GeneratedDraft } from '../../core/content/generateContentDraft/saveContentGeneration/saveContentGeneration'
import type { WritingPreferenceInput } from '../../../../schemas/writing.schema'
import { ModelReviewAction } from './ModelReviewAction'
import { GenerationValidation } from './GenerationDraftReview/GenerationValidation/GenerationValidation'
import { generationApi, writingApi, type StudioEntry } from './studioApi'
import { StudioError, StudioSection, StudioSelect, StudioText } from './StudioControls'

const kinds = ['stylistic', 'factual', 'requirements', 'platform', 'mixed'] as const

export function GeneratedContentInspector(props: {
  projectId: string
  entry: StudioEntry
  active: boolean
}) {
  const [kind, setKind] = useState<(typeof kinds)[number]>('stylistic')
  const [note, setNote] = useState('')
  const [suggestion, setSuggestion] = useState('')
  const [modelSuggestions, setModelSuggestions] = useState<WritingPreferenceInput[]>([])
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState<unknown>()
  const id = props.entry.metadata.generation?.id
  const run = useSWR<{ draft: GeneratedDraft; metrics: Record<string, unknown> }>(
    props.active && id ? ['generation-history', props.projectId, id] : null,
    () =>
      generationApi({
        body: { operation: 'generation.get', projectId: props.projectId, id },
      }),
    { shouldRetryOnError: false },
  )
  const draft = run.data?.draft
  const record = async () => {
    if (!draft || !note.trim()) return
    setSaving(true)
    setError(undefined)
    setStatus('')
    try {
      await writingApi({
        projectId: props.projectId,
        body: {
          operation: 'feedback.record',
          input: {
            contentId: props.entry.metadata.id,
            profileId: draft.profile.id,
            profileVersion: draft.profile.version,
            strategyId: draft.strategy.id,
            strategyVersion: draft.strategy.version,
            model: draft.model.name,
            executionReference: draft.id,
            generated: { reference: draft.id },
            edited: { reference: props.entry.token },
            kind,
            feedback: note,
            suggestions:
              kind === 'stylistic'
                ? [
                    ...modelSuggestions,
                    ...(suggestion.trim()
                      ? [
                          {
                            rule: { instruction: suggestion.trim() },
                            intent: 'flexible',
                            formats: [draft.strategy.format],
                          },
                        ]
                      : []),
                  ]
                : [],
          },
        },
      })
      setNote('')
      setSuggestion('')
      setModelSuggestions([])
      setStatus('Feedback saved. Review any preference suggestion in Writing Profiles.')
    } catch (failure) {
      setError(failure)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className='flex flex-col gap-2'>
      <StudioError error={run.error ?? error} />
      {draft && (
        <>
          <p className='text-xs text-muted-foreground'>
            {draft.model.name} · {draft.model.mechanism} ·{' '}
            {new Date(draft.generatedAt).toLocaleString()}
          </p>
          <GenerationValidation draft={draft} />
          <StudioSection title='Compare generated and saved Markdown'>
            <StudioText
              label='Original generated Markdown'
              multiline
              value={draft.body}
              disabled
              onChange={() => {}}
            />
            <StudioText
              label='Saved Markdown'
              multiline
              value={props.entry.body}
              disabled
              onChange={() => {}}
            />
          </StudioSection>
          {props.entry.metadata.status === 'approved' && (
            <>
              <StudioSelect
                label='Feedback type'
                value={kind}
                options={kinds.map((value) => ({ value, label: value }))}
                onChange={(value) => setKind(value as (typeof kinds)[number])}
              />
              <StudioText
                label='Editorial feedback'
                value={note}
                multiline
                onChange={setNote}
              />
              {kind === 'stylistic' && (
                <ModelReviewAction
                  key={props.entry.token}
                  projectId={props.projectId}
                  draft={draft}
                  approved={{ id: props.entry.metadata.id, token: props.entry.token }}
                  onSuggestions={setModelSuggestions}
                />
              )}
              {kind === 'stylistic' && (
                <StudioText
                  label='Optional preference suggestion'
                  value={suggestion}
                  onChange={setSuggestion}
                />
              )}
              <Button
                size='sm'
                variant='outline'
                disabled={saving || !note.trim()}
                onClick={() => void record()}
              >
                Record feedback
              </Button>
              {status && <p role='status'>{status}</p>}
            </>
          )}
        </>
      )}
    </div>
  )
}
