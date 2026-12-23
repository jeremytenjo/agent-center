import { StudioDraftRecovery } from '../StudioDraftRecovery/StudioDraftRecovery'
import type { GenerationTarget } from '../ContentGeneration'
import type { OpenStudioEntry } from '../OpportunityDetail/OpportunityDetail'
import { PlannedSchedule } from './PlannedSchedule'
import { SectionErrorBoundary } from '../../../../../components/ui/SectionErrorBoundary/SectionErrorBoundary'

/** Private drafts to finish and the agent's proposed schedule, each isolated so one failure leaves the posts list usable. */
export function PostsHomeNotices(props: {
  active: boolean
  projectId?: string
  onGenerate: (target: GenerationTarget) => void
  onOpenGenerated: OpenStudioEntry
  onScheduled: () => void
}) {
  return (
    <>
      <SectionErrorBoundary label='Private drafts'>
        <StudioDraftRecovery
          active={props.active}
          projectId={props.projectId}
          onGenerate={props.onGenerate}
          onOpen={props.onOpenGenerated}
        />
      </SectionErrorBoundary>
      <SectionErrorBoundary label='Planned schedule'>
        <PlannedSchedule
          active={props.active}
          projectId={props.projectId}
          onScheduled={props.onScheduled}
        />
      </SectionErrorBoundary>
    </>
  )
}
