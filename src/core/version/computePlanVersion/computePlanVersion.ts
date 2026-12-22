import { createHash } from 'node:crypto'

import type { FeatureDefinition } from '../../../schemas/feature.schema'
import { stableStringify } from '../../../utils/api/stableStringify/stableStringify'

/**
 * Hash the authoritative planning content of a feature. Presentation metadata,
 * lifecycle status, and proposal notes are deliberately excluded so routine
 * status changes do not invalidate a human approval.
 */
export function computePlanVersion(props: { feature: FeatureDefinition }): {
  planVersion: string
  contentHash: string
} {
  const {
    approval: _approval,
    metadata: _metadata,
    status: _status,
    ...planningContent
  } = props.feature
  const content = stableStringify({ value: planningContent })
  const contentHash = createHash('sha256').update(content).digest('hex').slice(0, 16)
  return { planVersion: `v1-${contentHash}`, contentHash }
}

export function hashContent(props: { value: unknown }): string {
  return createHash('sha256')
    .update(stableStringify({ value: props.value }))
    .digest('hex')
    .slice(0, 16)
}
