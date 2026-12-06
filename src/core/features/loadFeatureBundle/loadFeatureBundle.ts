import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { loadFeatureDefinition } from '../../loading/loadFeatureDefinition/loadFeatureDefinition'
import type { LoaderDiagnostic } from '../../loading/staticModuleLoader/staticModuleLoader'
import { resolveFeatureDirectory } from '../../repositories/featureRepository/resolveFeatureDirectory/resolveFeatureDirectory'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { readFeatureState } from '../../repositories/stateRepository/stateRepository'
import { computePlanVersion } from '../../version/computePlanVersion/computePlanVersion'
import { readBoundFeature } from '../../runtime/boundFeature/boundFeature'

/**
 * A feature agent runs against one feature. The spawn wrapper exports
 * AC_FEATURE_ID, so every CLI/MCP read or write that loads a different feature
 * fails at the core boundary instead of relying on prompt discipline.
 */
export function enforceFeatureScope(props: { featureId: string }): void {
  const bound = readBoundFeature().featureId
  if (bound && bound !== props.featureId) {
    throw new AgentCenterError({
      code: ERROR_CODES.featureScope,
      message: `This agent is scoped to feature "${bound}" and cannot access "${props.featureId}".`,
      details: { boundFeatureId: bound, requestedFeatureId: props.featureId },
    })
  }
}

export async function loadFeatureBundle(props: {
  root: string
  featureId: string
}): Promise<{
  feature: FeatureDefinition
  state: FeatureState
  featureDirectory: string
  entryFile: string
  planVersion: string
  contentHash: string
  stateFile: string
  diagnostics: LoaderDiagnostic[]
}> {
  enforceFeatureScope({ featureId: props.featureId })
  const { featuresRoot } = await resolveFeaturesRoot({ root: props.root })
  const paths = await resolveFeatureDirectory({
    featuresRoot,
    featureId: props.featureId,
  })
  const loaded = await loadFeatureDefinition({
    featuresRoot,
    featureId: props.featureId,
  })
  if (!loaded.feature) {
    throw new AgentCenterError({
      code: ERROR_CODES.validationFailed,
      message: `Feature "${props.featureId}" could not be loaded.`,
      details: { diagnostics: loaded.diagnostics },
    })
  }

  const version = computePlanVersion({ feature: loaded.feature })
  const { state } = await readFeatureState({
    featureId: props.featureId,
    stateFile: paths.stateFile,
  })

  return {
    feature: loaded.feature,
    state,
    featureDirectory: paths.featureDirectory,
    entryFile: loaded.entryFile,
    planVersion: version.planVersion,
    contentHash: version.contentHash,
    stateFile: paths.stateFile,
    diagnostics: loaded.diagnostics,
  }
}
