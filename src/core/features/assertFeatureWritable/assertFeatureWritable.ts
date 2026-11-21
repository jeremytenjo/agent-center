import type { FeatureState } from '../../../schemas/state.schema'
import { FeatureManagerError, ERROR_CODES } from '../../errors/FeatureManagerError'
import { isFeatureArchived } from '../deriveFeatureStage/deriveFeatureStage'

/**
 * One guard for every mutation entry point. An archived feature is shipped
 * work: nothing changes it except an explicit, reasoned unarchive.
 */
export function assertFeatureWritable(props: {
  state: FeatureState
  featureId: string
}): void {
  if (!isFeatureArchived(props.state)) return
  throw new FeatureManagerError({
    code: ERROR_CODES.invalidTransition,
    message: `Feature ${props.featureId} is archived and read-only. Unarchive it with a reason to make changes.`,
    details: {
      featureId: props.featureId,
      archivedAt: props.state.archive?.archivedAt ?? null,
    },
  })
}

// Tests: tests/featureArchiveReadOnly.test.ts covers the task, decision, quality,
// and agent entry points, including that an archived feature changes nothing.
