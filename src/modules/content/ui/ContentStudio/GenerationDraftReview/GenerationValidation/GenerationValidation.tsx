import type { GeneratedDraft } from '../../../../core/content/generateContentDraft/saveContentGeneration/saveContentGeneration'
import { StudioError, StudioSection } from '../../StudioControls'
import { Badge } from '../../../../../../components/ui/badge'

export function GenerationValidation(props: { draft: GeneratedDraft }) {
  const flagged = props.draft.validation.claims.filter(
    (claim) => claim.status === 'unsupported' || claim.status === 'contradictory',
  ).length
  return (
    <div className='flex flex-col gap-2'>
      {flagged > 0 && (
        <StudioError
          error={
            flagged +
            (flagged === 1
              ? ' claim in the original draft needs correction.'
              : ' claims in the original draft need correction.')
          }
        />
      )}
      <StudioSection title='Claim review'>
        {props.draft.validation.claims.map((claim, index) => (
          <div key={index} className='flex flex-col gap-1 border-b pb-2'>
            <div>
              <Badge variant='outline'>{claim.status.replace('-', ' ')}</Badge>
            </div>
            <p className='whitespace-pre-wrap break-words'>{claim.text}</p>
            <p className='text-xs text-muted-foreground'>{claim.reason}</p>
            {(
              claim.citations ??
              claim.sources.map((source) => ({ source, quote: undefined }))
            ).map((citation, citationIndex) => (
              <p
                key={citationIndex}
                className='break-words text-xs text-muted-foreground'
              >
                {citation.source}
                {citation.quote ? ' · “' + citation.quote + '”' : ''}
              </p>
            ))}
          </div>
        ))}
      </StudioSection>
    </div>
  )
}
