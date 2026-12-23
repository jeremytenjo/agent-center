import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '../../../../components/ui/button'
import { Checkbox } from '../../../../components/ui/checkbox'
import type { AgentModelSettingsView } from '../../../../schemas/agentModel.schema'
import type { WritingPreferenceInput } from '../../../../schemas/writing.schema'
import type { GeneratedDraft } from '../../core/content/generateContentDraft/saveContentGeneration/saveContentGeneration'
import { generationApi } from './studioApi'
import { StudioError, StudioSection, StudioSelect } from './StudioControls'

export function ModelReviewAction(props: {
  projectId: string
  draft: GeneratedDraft
  approved?: { id: string; token: string }
  onSuggestions?: (suggestions: WritingPreferenceInput[]) => void
}) {
  const [modelId, setModelId] = useState(props.draft.model.id)
  const [authorized, setAuthorized] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [response, setResponse] = useState<{
    review: {
      notes?: { claim: number; note: string }[]
      suggestions?: WritingPreferenceInput[]
    }
    metrics: { model: string; mechanism: string }
  }>()
  const models = useSWR<AgentModelSettingsView>(
    ['generation-models', props.projectId],
    () => generationApi({ body: { operation: 'models', projectId: props.projectId } }),
  )
  const available =
    models.data?.models.filter(
      (item) =>
        item.enabled && (item.auth.type === 'api-key' || item.runtime === 'claude'),
    ) ?? []
  const selected = available.find((item) => item.id === modelId)
  const submit = async () => {
    if (!authorized || !selected || busy) return
    setBusy(true)
    setError(undefined)
    try {
      const result = await generationApi<NonNullable<typeof response>>({
        body: {
          operation: 'generation.review',
          projectId: props.projectId,
          id: props.draft.id,
          task: props.approved ? 'stylistic-feedback' : 'claims',
          modelId,
          authorizeModelUse: true,
          contentId: props.approved?.id,
          expected: props.approved?.token,
        },
      })
      setResponse(result)
      if (result.review.suggestions) props.onSuggestions?.(result.review.suggestions)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
      setAuthorized(false)
    }
  }
  return (
    <StudioSection
      title={
        props.approved
          ? 'Suggest stylistic preferences'
          : 'Optional model-assisted review'
      }
      lazy
    >
      <StudioSelect
        label='Review model'
        value={selected?.id ?? 'none'}
        onChange={(value) => {
          setModelId(value)
          setAuthorized(false)
        }}
        options={[
          { value: 'none', label: 'Select…' },
          ...available.map((item) => ({
            value: item.id,
            label:
              item.model +
              (item.auth.type === 'api-key' ? ' · API' : ' · Claude Code sign-in'),
          })),
        ]}
      />
      <label className='flex items-start gap-2'>
        <Checkbox
          checked={authorized}
          disabled={!selected || busy}
          onCheckedChange={(value) => setAuthorized(value === true)}
        />
        {props.approved
          ? 'Authorize sending the original and approved text to this model for stylistic suggestions.'
          : 'Authorize sending the generated claims and their development evidence to this model for editorial advice.'}
      </label>
      <Button
        size='sm'
        variant='outline'
        disabled={!authorized || busy || !selected}
        onClick={() => void submit()}
      >
        {busy
          ? 'Reviewing…'
          : props.approved
            ? 'Analyze approved edits'
            : 'Review claims with model'}
      </Button>
      <StudioError error={error ?? models.error} />
      {response && (
        <div className='flex flex-col gap-2' role='status'>
          <p className='text-xs text-muted-foreground'>
            Editorial suggestions from {response.metrics.model} ·{' '}
            {response.metrics.mechanism}
          </p>
          {response.review.notes?.map((note, index) => (
            <p key={index}>
              Claim {note.claim + 1} · {note.note}
            </p>
          ))}
          {response.review.suggestions?.map((suggestion, index) => (
            <p key={index}>{suggestion.rule.instruction}</p>
          ))}
          {!(response.review.notes?.length || response.review.suggestions?.length) && (
            <p>The model returned no suggestions.</p>
          )}
        </div>
      )}
    </StudioSection>
  )
}
