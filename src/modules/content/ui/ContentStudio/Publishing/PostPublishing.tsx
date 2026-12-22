import { Separator } from '../../../../../components/ui/separator'
import type { ContentReference, StudioEntry } from '../studioApi'
import { PortfolioSchedules } from './PortfolioSchedules'
import { PostPublishingJobs } from './PostPublishingJobs'
import { PublishingInspector } from './PublishingInspector'

/** Publishing inside a post: its own status and jobs, then publish or schedule. */
export function PostPublishing(props: {
  entry: StudioEntry
  reference: ContentReference
  disabled: boolean
  onRecorded: () => void
  onOpenSettings?: () => void
}) {
  return (
    <div className='flex flex-col gap-3'>
      <PostPublishingJobs
        reference={props.reference}
        publications={props.entry.metadata.publications}
        onChanged={props.onRecorded}
        onOpenSettings={props.onOpenSettings}
      />
      <PortfolioSchedules reference={props.reference} onChanged={props.onRecorded} />
      <Separator />
      <PublishingInspector
        entry={props.entry}
        reference={props.reference}
        disabled={props.disabled}
        onRecorded={props.onRecorded}
      />
    </div>
  )
}
