import {
  buildFeatureSummary,
  type FeatureSummaryView,
} from '../../presentation/buildFeatureViews/buildFeatureViews'
import { discoverFeatures } from '../discoverFeatures/discoverFeatures'
import { loadFeatureBundle } from '../loadFeatureBundle/loadFeatureBundle'
import { isFeatureArchived } from '../deriveFeatureStage/deriveFeatureStage'
import { validateFeature } from '../../validation/validateFeature/validateFeature'
import { inspectMergeGate } from '../mergeGate/mergeGate'
import { readBoundFeature } from '../../runtime/boundFeature/boundFeature'

type FeatureListOptions = {
  root: string
  claimStaleMinutes?: number
  includeArchived?: boolean
}

type FeatureListEntry = {
  summary: FeatureSummaryView
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
}

export async function listFeatureEntries(props: FeatureListOptions): Promise<{
  entries: FeatureListEntry[]
  invalid: {
    featureId: string
    diagnostics: { code: string; message: string; file: string }[]
  }[]
  diagnostics: { code: string; message: string; file: string }[]
}> {
  const discovery = await discoverFeatures({ root: props.root })
  const bound = readBoundFeature().featureId
  const features = bound
    ? discovery.features.filter((feature) => feature.id === bound)
    : discovery.features
  const invalid = bound
    ? discovery.invalid.filter((entry) => entry.featureId === bound)
    : [...discovery.invalid]

  const summaries = await Promise.all(
    features.map(async (feature) => {
      try {
        const bundle = await loadFeatureBundle({
          root: props.root,
          featureId: feature.id,
        })
        if (props.includeArchived !== true && isFeatureArchived(bundle.state)) return null
        const validation = validateFeature({
          feature: bundle.feature,
          state: bundle.state,
          planVersion: bundle.planVersion,
          loaderDiagnostics: bundle.diagnostics,
          claimStaleMinutes: props.claimStaleMinutes,
        })
        const { summary } = buildFeatureSummary({
          feature: bundle.feature,
          state: bundle.state,
          planVersion: bundle.planVersion,
          validation,
          merge: await inspectMergeGate({
            root: props.root,
            feature: bundle.feature,
            state: bundle.state,
            planVersion: bundle.planVersion,
          }),
        })
        return { summary, bundle }
      } catch (error) {
        invalid.push({
          featureId: feature.id,
          diagnostics: [
            {
              code: 'AC105',
              message: error instanceof Error ? error.message : String(error),
              file: `${discovery.featuresRoot}/${feature.id}`,
            },
          ],
        })
        return null
      }
    }),
  )

  return {
    entries: summaries
      .filter((entry): entry is FeatureListEntry => entry !== null)
      .filter(
        (entry) => props.includeArchived === true || entry.summary.status !== 'archived',
      )
      .sort((left, right) => left.summary.title.localeCompare(right.summary.title)),
    invalid,
    diagnostics: discovery.diagnostics,
  }
}

export async function listFeatures(props: FeatureListOptions) {
  const { entries, invalid, diagnostics } = await listFeatureEntries({
    root: props.root,
    claimStaleMinutes: props.claimStaleMinutes,
    includeArchived: props.includeArchived,
  })
  return { features: entries.map((entry) => entry.summary), invalid, diagnostics }
}
