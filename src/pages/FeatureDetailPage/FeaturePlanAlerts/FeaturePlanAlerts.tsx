import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '../../../components/ui/alert'
import { Button } from '../../../components/ui/button'
import {
  changedSectionDescriptions,
  findingExplanation,
} from '../utils/featureDetailText'

export type FeaturePlanAlertsProps = {
  detail: FeatureDetailView
  onReviewApproval: () => void
  onReviewSummary: () => void
}

/** Warns when the plan changed after approval or validation errors block verification. */
export function FeaturePlanAlerts(props: FeaturePlanAlertsProps) {
  const { detail } = props
  const approval = detail.summary.approval
  const blockingErrors = detail.validation.errors
  if (!approval.stale && blockingErrors.length === 0) return null

  return (
    <div className='flex flex-col gap-3'>
      {approval.stale ? (
        <Alert variant='destructive'>
          <AlertTitle>Plan changed after approval</AlertTitle>
          <AlertDescription>
            <p>
              The current plan <span className='font-mono'>{detail.planVersion}</span> is
              not approved. Approving it accepts the current planning record, including:
            </p>
            {approval.changedSections.length > 0 ? (
              <ul className='mt-2 list-disc pl-4'>
                {approval.changedSections.map((section) => (
                  <li key={section}>
                    <strong>{section}</strong>
                    {changedSectionDescriptions[section]
                      ? ` — ${changedSectionDescriptions[section]}`
                      : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p className='mt-2'>
                The plan content changed since the last approval. Review the whole plan.
              </p>
            )}
            <p className='mt-2'>
              Approval does not approve the existing T-02 or T-03 implementation by
              itself. Those tasks were claimed under an older plan and must be reworked or
              re-claimed under the current plan before review.
            </p>
          </AlertDescription>
          <AlertAction>
            <Button variant='outline' size='sm' onClick={props.onReviewApproval}>
              Review approval
            </Button>
          </AlertAction>
        </Alert>
      ) : null}
      {blockingErrors.length > 0 ? (
        <Alert variant='destructive'>
          <AlertTitle>
            {blockingErrors.length} issue{blockingErrors.length === 1 ? '' : 's'} blocking
            verification
          </AlertTitle>
          <AlertDescription>
            <ul className='flex list-disc flex-col gap-2 pl-4'>
              {blockingErrors.slice(0, 3).map((error) => (
                <li key={`${error.code}-${error.entityId ?? error.message}`}>
                  <div>{findingExplanation(error)}</div>
                  <div className='mt-0.5 font-mono text-[11px] opacity-80'>
                    {error.code}
                  </div>
                </li>
              ))}
            </ul>
            <p className='mt-2'>
              Next: approve the current plan, then rework or re-claim the affected tasks
              and re-run verification against the new plan version.
            </p>
          </AlertDescription>
          <AlertAction>
            <Button variant='outline' size='sm' onClick={props.onReviewSummary}>
              Review in Summary
            </Button>
          </AlertAction>
        </Alert>
      ) : null}
    </div>
  )
}
