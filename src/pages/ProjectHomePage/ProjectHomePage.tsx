import { FeaturesListPage } from '../FeaturesListPage/FeaturesListPage'
import type { FeatureSummaryView } from '../../core/presentation/buildFeatureViews/buildFeatureViews'

export function ProjectHomePage(props: {
  refreshKey?: number
  onOpenFeature: (featureId: string, status: FeatureSummaryView['status']) => void
  onCreateFeature: () => void
}) {
  return (
    <main className='flex w-full min-w-0 flex-1 flex-col gap-7 px-6 py-10'>
      <FeaturesListPage
        embedded
        {...(props.refreshKey !== undefined ? { refreshKey: props.refreshKey } : {})}
        onCreateFeature={props.onCreateFeature}
        onOpenFeature={props.onOpenFeature}
      />
    </main>
  )
}
