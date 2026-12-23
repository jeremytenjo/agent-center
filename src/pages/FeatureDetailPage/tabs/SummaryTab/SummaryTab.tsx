import type { FeatureDetailView } from '../../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { Section } from '../../../../components/ui/Ui'
import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { useSummaryReview } from './useSummaryReview/useSummaryReview'
import { PlanDiffDialog } from './PlanDiffDialog/PlanDiffDialog'
import { PlanApprovalPanel } from './PlanApprovalPanel/PlanApprovalPanel'
import { PlanningDetails } from './PlanningDetails/PlanningDetails'

export type SummaryTabProps = {
  detail: FeatureDetailView
  onRefresh: () => void
  onOpenTasks: (query?: string) => void
}

export function SummaryTab(props: SummaryTabProps) {
  const summaryReview = useSummaryReview(props)
  const { setDetailsOpen, detail, planDiff, openPlanDiff, feature, detailsOpen } =
    summaryReview

  return (
    <div className='flex flex-col gap-4'>
      <Section
        title='Why this matters'
        action={
          <Button
            variant='outline'
            size='sm'
            onClick={() => {
              setDetailsOpen(true)
              if (detail.summary.approval.stale && !planDiff) void openPlanDiff()
            }}
          >
            Plan details
          </Button>
        }
      >
        <dl className='grid gap-5'>
          <div className='flex flex-col gap-1.5'>
            <dt className='text-xs font-medium text-muted-foreground'>Problem</dt>
            <dd className='text-sm leading-relaxed text-pretty'>
              {feature.discovery.problem || 'No problem statement recorded.'}
            </dd>
          </div>
          <div className='flex flex-col gap-1.5'>
            <dt className='text-xs font-medium text-muted-foreground'>
              Intended outcome
            </dt>
            <dd className='text-sm leading-relaxed text-pretty'>
              {feature.discovery.desiredOutcome || 'No desired outcome recorded.'}
            </dd>
          </div>
          <div className='flex flex-col gap-1.5'>
            <dt className='text-xs font-medium text-muted-foreground'>Features</dt>
            <dd>
              {feature.requirements.length === 0 ? (
                <p className='text-sm text-muted-foreground'>No features recorded.</p>
              ) : (
                <ul className='flex list-disc flex-col gap-2 pl-5 text-sm'>
                  {feature.requirements.map((requirement) => (
                    <li key={requirement.id}>
                      <span className='font-medium'>{requirement.title}</span>
                      {requirement.description ? (
                        <p className='text-muted-foreground'>{requirement.description}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        </dl>
      </Section>

      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-5xl'>
          <DialogHeader>
            <DialogTitle>Plan details</DialogTitle>
            <DialogDescription>
              The planning record and human plan approval. See History for changes.
            </DialogDescription>
          </DialogHeader>
          <div className='divide-y divide-border'>
            <PlanningDetails review={summaryReview} />

            <PlanApprovalPanel review={summaryReview} />
          </div>
        </DialogContent>
      </Dialog>

      <PlanDiffDialog review={summaryReview} />
    </div>
  )
}
