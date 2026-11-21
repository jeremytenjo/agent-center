import { useEffect, useState } from 'react'

import { Alert, AlertDescription, AlertTitle } from '../ui/alert'
import { isEmbedded, withAgentCenterParams } from '../../lib/agentFeatureUrl'
import { apiGet } from '../../utils/api'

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

  useEffect(() => {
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
  }, [props.featureId])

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
              target={isEmbedded() ? '_blank' : undefined}
              rel={isEmbedded() ? 'noreferrer' : undefined}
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
              target={isEmbedded() ? '_blank' : undefined}
              rel={isEmbedded() ? 'noreferrer' : undefined}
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
