import { useCallback, useEffect, useState } from 'react'
import { apiGet, apiPost } from '../../../../../utils/api/api/api'
import { useReviewerIdentity } from '../../../../../utils/features/useReviewerIdentity/useReviewerIdentity'
import { summarizePlanDiff } from '../utils/summaryDetails/summaryDetails'
import type { SummaryTabProps } from '../SummaryTab'

export function useSummaryReview(props: SummaryTabProps) {
  const detail = props.detail
  const feature = detail.feature
  const { reviewer: defaultReviewer } = useReviewerIdentity()
  const [reviewer, setReviewer] = useState('')
  const effectiveReviewer = reviewer || defaultReviewer
  const [note, setNote] = useState('')
  const [acknowledged, setAcknowledged] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [approvalError, setApprovalError] = useState<string | null>(null)
  const [approvalOpen, setApprovalOpen] = useState(!detail.summary.approval.approved)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [planDiff, setPlanDiff] = useState<{
    diff: string
    baseCommit: string | null
  } | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [diffError, setDiffError] = useState<string | null>(null)
  const canApprove =
    !submitting &&
    effectiveReviewer.trim().length > 0 &&
    detail.validation.criticalUnvalidatedAssumptionIds.every((id) =>
      acknowledged.includes(id),
    )

  const openPlanDiff = useCallback(
    async (openDialog = false): Promise<void> => {
      if (openDialog) setDiffOpen(true)
      setDiffLoading(true)
      setDiffError(null)
      setPlanDiff(null)
      try {
        setPlanDiff(
          await apiGet<{ diff: string; baseCommit: string | null }>({
            path: `/api/features/${encodeURIComponent(feature.id)}/plan-diff`,
          }),
        )
      } catch (error) {
        setDiffError(error instanceof Error ? error.message : String(error))
      } finally {
        setDiffLoading(false)
      }
    },
    [feature.id],
  )

  useEffect(() => {
    const openDetails = (): void => {
      setDetailsOpen(true)
      if (detail.summary.approval.stale) void openPlanDiff()
    }
    window.addEventListener('ac:open-details', openDetails)
    return () => window.removeEventListener('ac:open-details', openDetails)
  }, [detail.summary.approval.stale, openPlanDiff])

  const taskByCriterion = new Map<string, string[]>()
  for (const task of feature.tasks) {
    for (const criterion of task.acceptanceCriteria) {
      taskByCriterion.set(criterion, [...(taskByCriterion.get(criterion) ?? []), task.id])
    }
  }

  const acknowledge = (id: string): void => {
    setAcknowledged((current) =>
      current.includes(id)
        ? current.filter((candidate) => candidate !== id)
        : [...current, id],
    )
  }

  const submitApproval = async (): Promise<void> => {
    setSubmitting(true)
    setApprovalError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(feature.id)}/approve`,
        body: {
          confirmHuman: true,
          approvedBy: effectiveReviewer,
          note: note || undefined,
          acknowledgedAssumptionIds: acknowledged,
          approveRubrics: true,
          checklist: {
            problemUnderstood: true,
            usersIdentified: true,
            outcomeClear: true,
            worthBuilding: true,
          },
        },
      })
      setReviewer('')
      setNote('')
      setApprovalOpen(false)
      props.onRefresh()
    } catch (error) {
      setApprovalError(error instanceof Error ? error.message : String(error))
    } finally {
      setSubmitting(false)
    }
  }

  const diffSummary = planDiff ? summarizePlanDiff(planDiff.diff) : null
  const approvalReady =
    detail.summary.approval.approved && detail.validation.errors.length === 0
  return {
    setDetailsOpen,
    detail,
    planDiff,
    openPlanDiff,
    feature,
    detailsOpen,
    taskByCriterion,
    approvalOpen,
    setApprovalOpen,
    approvalReady,
    diffLoading,
    canApprove,
    submitApproval,
    submitting,
    diffSummary,
    approvalError,
    acknowledged,
    acknowledge,
    effectiveReviewer,
    setReviewer,
    note,
    setNote,
    diffOpen,
    setDiffOpen,
    diffError,
  }
}

export type SummaryReview = ReturnType<typeof useSummaryReview>
