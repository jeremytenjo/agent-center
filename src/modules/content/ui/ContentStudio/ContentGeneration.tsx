import { useContentGeneration } from './useContentGeneration/useContentGeneration'
import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { type GenerationInput } from '../../../../schemas/contentGeneration.schema'
import { StudioError } from './StudioControls'
import { GenerationRequestForm } from './GenerationRequestForm/GenerationRequestForm'
import { GenerationDraftReview } from './GenerationDraftReview/GenerationDraftReview'

export type GenerationTarget = {
  projectId: string
  sources: Partial<GenerationInput['sources']>
  category?: GenerationInput['category']
  draftId?: string
}

export type ContentGenerationProps = {
  target: GenerationTarget
  onClose: () => void
  onSaved: (result: {
    projectId: string
    id: string
    category: GenerationInput['category']
  }) => void
}

export function ContentGeneration(props: ContentGenerationProps) {
  const generation = useContentGeneration(props)
  const {
    busy,
    error,
    revise,
    setRevise,
    profiles,
    strategies,
    models,
    pending,
    draft,
    revisionMode,
  } = generation
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) props.onClose()
      }}
    >
      <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-3xl'>
        <DialogHeader>
          <DialogTitle>
            {revisionMode ? 'Generate content' : 'Review generated draft'}
          </DialogTitle>
          <DialogDescription>
            Drafts require editorial review. Saved content is visible to anyone with
            repository access.
          </DialogDescription>
        </DialogHeader>
        <StudioError
          error={
            error ?? pending.error ?? profiles.error ?? strategies.error ?? models.error
          }
        />
        {revisionMode && <GenerationRequestForm generation={generation} />}
        {draft && !revisionMode && (
          <GenerationDraftReview
            generation={generation}
            draft={draft}
            onSaved={props.onSaved}
            onClose={props.onClose}
          />
        )}
        {revise && (
          <Button
            size='sm'
            variant='ghost'
            className='self-start'
            disabled={Boolean(busy)}
            onClick={() => setRevise(undefined)}
          >
            Return to draft
          </Button>
        )}
        {busy && (
          <p role='status' className='text-muted-foreground'>
            {busy}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
