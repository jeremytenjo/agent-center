import type {
  HandoffRevision,
  HandoffRun,
} from '../../../../../../schemas/handoff.schema'
import type { HandoffView } from '../../../../../../schemas/handoffView.schema'

export type ExecutionSelection = {
  revision: HandoffRevision | null
  run: HandoffRun | null
  attemptNumber: number | null
  revisionRuns: HandoffRun[]
  isViewingHistorical: boolean
  currentRun: HandoffRun | null
}

/**
 * Resolves the active revision and execution attempt from the user's explicit
 * selection (if valid) or defaults to the current revision and active/latest
 * attempt. Historical selections stay pinned even when newer revisions or
 * attempts arrive.
 */
export function resolveExecutionSelection(props: {
  view: HandoffView
  selectedRevision: number | null
  selectedRunId: string | null
}): { selection: ExecutionSelection } {
  const { view } = props
  const currentRevisionNumber =
    view.revisions.find((r) => r.revision === view.handoff.currentRevision)?.revision ??
    view.revisions.at(-1)?.revision ??
    null

  const pickDefaultRunForRevision = (
    revisionNumber: number | null,
  ): HandoffRun | null => {
    if (revisionNumber === null) return null
    const revRuns = view.runs.filter((run) => run.revision === revisionNumber)
    if (revRuns.length === 0) return null
    const active = revRuns.find(
      (run) => run.status === 'running' || run.status === 'reserved',
    )
    if (active) return active
    const nonCancelled = [...revRuns].reverse().find((run) => run.status !== 'cancelled')
    return nonCancelled ?? revRuns.at(-1) ?? null
  }

  const currentRun = pickDefaultRunForRevision(currentRevisionNumber)

  // 1. Explicit run selection takes priority if that run still exists on this handoff.
  const explicitRun = props.selectedRunId
    ? (view.runs.find((run) => run.id === props.selectedRunId) ?? null)
    : null

  const resolvedRevisionNumber = explicitRun
    ? explicitRun.revision
    : props.selectedRevision !== null &&
        view.revisions.some((r) => r.revision === props.selectedRevision)
      ? props.selectedRevision
      : currentRevisionNumber

  const revision =
    resolvedRevisionNumber !== null
      ? (view.revisions.find((r) => r.revision === resolvedRevisionNumber) ?? null)
      : null

  const revisionRuns =
    revision !== null ? view.runs.filter((run) => run.revision === revision.revision) : []

  const run = explicitRun ?? pickDefaultRunForRevision(revision?.revision ?? null)
  const attemptNumber = run ? view.runs.findIndex((item) => item.id === run.id) + 1 : null

  const isViewingHistorical = Boolean(
    (revision &&
      currentRevisionNumber !== null &&
      revision.revision !== currentRevisionNumber) ||
    (run && currentRun && run.id !== currentRun.id),
  )

  return {
    selection: {
      revision,
      run,
      attemptNumber,
      revisionRuns,
      isViewingHistorical,
      currentRun,
    },
  }
}
