import { useState } from 'react'
import useSWR from 'swr'
import { apiGet, apiPost } from '../../../../utils/api/api/api'
import { useHostCapability } from '../../../../utils/host/host/hostCapabilities'
import { useReviewerIdentity } from '../../../../utils/features/useReviewerIdentity/useReviewerIdentity'
import { dispatchWorkspaceProjectFileChanged } from '../../../../modules/workspace/lib/workspaceProjectFile/workspaceProjectFile'
import {
  pendingActionResultSchema,
  pendingActionsResponseSchema,
  type PendingAction,
  type PendingActionChoice,
} from '../../../../schemas/pendingAction.schema'
import type { AutonomyKind } from '../../../../schemas/autonomy.schema'

export type PendingActionBusy = {
  actionId: string
  choice: PendingActionChoice | 'always'
}

/** What a feature waits on, and the person's answers to it from the agent chat. */
export function usePendingActions(props: { featureId: string; agentId: string }) {
  const { reviewer } = useReviewerIdentity()
  const approvals = useHostCapability('featureApprovals')
  const path = `/api/features/${encodeURIComponent(props.featureId)}/pending-actions`
  const { data, error, mutate } = useSWR(
    approvals ? path : null,
    (requestPath: string) =>
      apiGet({ path: requestPath, schema: pendingActionsResponseSchema }),
    { refreshInterval: 5000, revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const [busy, setBusy] = useState<PendingActionBusy | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const run = async (
    next: PendingActionBusy,
    work: () => Promise<string>,
  ): Promise<void> => {
    if (!reviewer) {
      setActionError('Set a git user.name or user.email so your answer has an author.')
      return
    }
    setBusy(next)
    setActionError(null)
    setNotice(null)
    try {
      setNotice(await work())
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(null)
    }
  }

  const respond = (action: PendingAction, choice: PendingActionChoice) =>
    run({ actionId: action.id, choice }, async () => {
      const result = await apiPost({
        path: `${path}/${encodeURIComponent(action.id)}`,
        body: { choice, confirmHuman: true, by: reviewer, agentId: props.agentId },
        schema: pendingActionResultSchema,
      })
      return result.summary
    })

  /** Hand this item to the agent, then let agents decide this kind from now on. */
  const alwaysLetAgents = (action: PendingAction & { kind: AutonomyKind }) =>
    run({ actionId: action.id, choice: 'always' }, async () => {
      // Delegate first: once the project lets agents decide, a delegation is refused.
      const result = await apiPost({
        path: `${path}/${encodeURIComponent(action.id)}`,
        body: {
          choice: 'delegate',
          confirmHuman: true,
          by: reviewer,
          agentId: props.agentId,
        },
        schema: pendingActionResultSchema,
      })
      const saved = await apiPost<{ ok: true; file: string }>({
        path: '/api/project/config?workspace=main',
        body: { features: { autonomy: { [action.kind]: 'agent' } } },
      })
      dispatchWorkspaceProjectFileChanged(saved.file)
      return `${result.summary} Agents now decide this kind of item in this project.`
    })

  return {
    actions: data?.actions ?? [],
    loadError: error instanceof Error ? error.message : null,
    reviewer,
    busy,
    actionError,
    notice,
    respond,
    alwaysLetAgents,
  }
}
