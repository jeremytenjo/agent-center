import type { GeneratedDraft } from '../../../core/content/generateContentDraft/saveContentGeneration/saveContentGeneration'
import { GenerationValidation } from './GenerationValidation/GenerationValidation'
import type { ContentGenerationProps } from '../ContentGeneration'
import { Button } from '../../../../../components/ui/button'
import { Checkbox } from '../../../../../components/ui/checkbox'
import { FieldGroup } from '../../../../../components/ui/field'
import { generationApi } from '../studioApi'
import { ModelReviewAction } from '../ModelReviewAction'
import { StudioSection, StudioText } from '../StudioControls'
import type { ContentGenerationState } from '../useContentGeneration/useContentGeneration'

/** A generated draft to edit, validate, review and save. */
export function GenerationDraftReview(props: {
  generation: ContentGenerationState
  draft: GeneratedDraft
  onSaved: ContentGenerationProps['onSaved']
  onClose: () => void
}) {
  const {
    projectId,
    preview,
    busy,
    generated,
    saved,
    setProposedTitle,
    setProposedBody,
    reviewed,
    setReviewed,
    setRevise,
    title,
    body,
    clearAuthorization,
    run,
    save,
  } = props.generation
  const { draft } = props
  return (
    <FieldGroup className='gap-3'>
      <p className='text-xs text-muted-foreground'>
        {saved ? 'Saved generation' : 'Private draft'} · {draft.model.name} ·{' '}
        {draft.profile.name} v{draft.profile.version} · strategy v{draft.strategy.version}
      </p>
      <StudioText
        label='Draft title'
        value={title}
        onChange={(value) => {
          setProposedTitle(value)
          setReviewed(false)
        }}
        disabled={Boolean(busy || saved)}
      />
      <StudioText
        label='Draft Markdown'
        multiline
        value={body}
        onChange={(value) => {
          setProposedBody(value)
          setReviewed(false)
        }}
        disabled={Boolean(busy || saved)}
      />
      {preview?.report.related && (
        <StudioSection title='Compare with current repository content'>
          <p className='font-medium'>{preview.report.related.title}</p>
          <pre className='max-h-60 overflow-auto whitespace-pre-wrap'>
            {preview.report.related.body}
          </pre>
        </StudioSection>
      )}
      <GenerationValidation draft={draft} />
      <ModelReviewAction key={draft.id} projectId={projectId} draft={draft} />
      {[
        ...draft.editorialNotes,
        ...draft.media.map((item) => 'Media suggestion · ' + item),
      ].map((text, index) => (
        <p key={index}>{text}</p>
      ))}
      {!saved && (
        <label className='flex items-start gap-2'>
          <Checkbox
            checked={reviewed}
            onCheckedChange={(value) => setReviewed(value === true)}
          />
          I reviewed the original claims and corrected any unsupported wording in this
          draft.
        </label>
      )}
      <div className='flex flex-wrap gap-2'>
        {saved ? (
          <Button
            onClick={() =>
              props.onSaved({ projectId, id: saved, category: draft.category })
            }
          >
            Open saved draft
          </Button>
        ) : (
          <Button
            disabled={!reviewed || !title.trim() || !body.trim() || Boolean(busy)}
            onClick={() => void save(false)}
          >
            Save new draft
          </Button>
        )}
        {preview?.report.related &&
          draft.related?.category === draft.category &&
          !saved && (
            <Button
              variant='outline'
              disabled={!reviewed || Boolean(busy)}
              onClick={() => void save(true)}
            >
              Apply revision to entry
            </Button>
          )}
        {generated && (
          <Button
            variant='outline'
            disabled={Boolean(busy)}
            onClick={() => {
              clearAuthorization()
              setRevise(draft.id)
            }}
          >
            Revise draft
          </Button>
        )}
        {!saved && (
          <Button
            variant='ghost'
            disabled={Boolean(busy)}
            onClick={() =>
              void run('Discarding…', async () => {
                await generationApi({
                  body: {
                    operation: 'generation.discard',
                    projectId,
                    id: draft.id,
                  },
                })
                props.onClose()
              })
            }
          >
            Discard private draft
          </Button>
        )}
      </div>
    </FieldGroup>
  )
}
