import { useEffect, useState } from 'react'
import { useHostCapability } from '@agent-center/utils/host/host/hostCapabilities'

import { Alert, AlertDescription, AlertTitle } from '@agent-center/components/ui/alert'
import { withAgentCenterParams } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { apiGet } from '@agent-center/utils/api/api/api'

type ApprovalNotice = {
  approved: boolean
  stale: boolean
  changedSections: string[]
  openDrafts: number
  planVersion: string
}

/**
 * Tells the conversation which approval is missing before the agent proposes or
 * implements more. Planning changes invalidate the human approval, so the chat
 * must show that state instead of letting work pile up against a stale plan.
 */
export function FeaturePlanNotice(props: { featureId: string }) {
  const [notice, setNotice] = useState<ApprovalNotice | null>(null)
  const approvals = useHostCapability('featureApprovals')

  useEffect(() => {
    if (!approvals) return
    let active = true
    apiGet<ApprovalNotice>({
      path: `/api/features/${encodeURIComponent(props.featureId)}/approval`,
    })
      .then((data) => {
        if (active) setNotice(data)
      })
      .catch(() => {
        if (active) setNotice(null)
      })
    return () => {
      active = false
    }
  }, [approvals, props.featureId])

  if (!notice) return null
  const needsApproval = !notice.approved || notice.stale
  if (!needsApproval && notice.openDrafts === 0) return null

  return (
    <Alert variant={needsApproval ? 'destructive' : 'default'}>
      <AlertTitle>
        {needsApproval
          ? notice.stale
            ? 'The plan changed since its last approval'
            : 'The plan is not approved'
          : `${notice.openDrafts} decision draft${notice.openDrafts === 1 ? '' : 's'} awaiting review`}
      </AlertTitle>
      <AlertDescription>
        {needsApproval ? (
          <span>
            {notice.stale && notice.changedSections.length > 0
              ? `Changed: ${notice.changedSections.join(', ')}. `
              : ''}
            The agent can keep proposing drafts, but it must not claim implementation work
            until a human approves the plan.{' '}
            <a
              className='underline underline-offset-2'
              href={withAgentCenterParams(
                `#/features/${encodeURIComponent(props.featureId)}/summary`,
              )}
            >
              Review the plan changes
            </a>
            .
          </span>
        ) : (
          <span>
            The plan is approved. A human can accept or reject the drafts.{' '}
            <a
              className='underline underline-offset-2'
              href={withAgentCenterParams(
                `#/features/${encodeURIComponent(props.featureId)}/decisions`,
              )}
            >
              Open decisions
            </a>
            .
          </span>
        )}
      </AlertDescription>
    </Alert>
  )
}
