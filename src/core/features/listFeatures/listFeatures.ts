import type { FeatureSummaryView } from '../../presentation/buildFeatureViews/buildFeatureViews'
import { discoverFeatures } from '../discoverFeatures/discoverFeatures'
import { loadFeatureBundle } from '../loadFeatureBundle/loadFeatureBundle'
import { isFeatureArchived } from '../deriveFeatureStage/deriveFeatureStage'
import { loadFeatureDetail } from '../loadFeatureDetail/loadFeatureDetail'

export async function listFeatures(props: {
  root: string
  claimStaleMinutes?: number
  includeArchived?: boolean
}): Promise<{
  features: FeatureSummaryView[]
  invalid: {
    featureId: string
    diagnostics: { code: string; message: string; file: string }[]
  }[]
  diagnostics: { code: string; message: string; file: string }[]
}> {
  const discovery = await discoverFeatures({ root: props.root })
  const bound = process.env.FM_FEATURE_ID?.trim()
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
        // The list needs status, not the planned-versus-actual file comparison;
        // skipping it keeps a refresh from scanning every feature's file graph.
        const { detail } = await loadFeatureDetail({
          root: props.root,
          featureId: feature.id,
          includeRepository: false,
          claimStaleMinutes: props.claimStaleMinutes,
        })
        return detail.summary
      } catch (error) {
        invalid.push({
          featureId: feature.id,
          diagnostics: [
            {
              code: 'FM105',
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
    features: summaries
      .filter((summary): summary is FeatureSummaryView => summary !== null)
      .filter(
        (summary) => props.includeArchived === true || summary.status !== 'archived',
      )
      .sort((left, right) => left.title.localeCompare(right.title)),
    invalid,
    diagnostics: discovery.diagnostics,
  }
}
